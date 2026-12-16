import { CameraView, useCameraPermissions, type BarcodeType } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, View } from 'react-native';

import { checkableAllergies, checkableDiets, foodFindings } from '@/core/nutrition/diet';
import { cleanBarcode, isValidGtin, restrictedBarcode, type ParsedProduct, type RestrictedBarcode } from '@/core/nutrition/foodApis';
import { NUTRIENT_LABELS } from '@/core/nutrition/servings';
import { findFoodByBarcode, saveFood } from '@/db/repos/nutrition';
import { DietFindings, Notice } from '@/features/nutrition/components';
import { FoodForm, valuesFromProduct } from '@/features/nutrition/FoodForm';
import { lookupOpenFoodFacts } from '@/features/nutrition/lookup';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { cameraErrorMessage, prepareWebScanner, webCameraSupported, type WebScanner } from '@/features/nutrition/webScanner';
import { useProfile } from '@/hooks/usePrefs';
import { haptic } from '@/services/haptics';
import { TextField, toast } from '@/ui/inputs';
import { Screen, Section } from '@/ui/layout';
import { Button, Card, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

const BARCODE_TYPES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e'];
const isWeb = Platform.OS === 'web';

type Phase =
  | { kind: 'scan' }
  | { kind: 'looking'; code: string }
  | { kind: 'review'; product: ParsedProduct }
  | { kind: 'not_found'; code: string }
  | { kind: 'restricted'; code: string; why: RestrictedBarcode }
  | { kind: 'failed'; code: string; message: string };

/** Codes no product database has (GS1 restricted ranges, audit NU-22): say what they are instead. */
const RESTRICTED_TEXT: Record<RestrictedBarcode, { title: string; body: string }> = {
  in_store: {
    title: 'A shop’s own label',
    body: 'Barcodes starting with 2 (or 02) are printed by the shop, usually for weighed or loose food, and often carry the price or weight. No product database has them. Search for the food, or enter it from the label.',
  },
  coupon: { title: 'A coupon or voucher', body: 'This barcode is for a coupon, not a food. Scan the product’s own barcode instead.' },
  internal: { title: 'A shop’s internal code', body: 'This short code is for a shop’s own use, so no product database has it. Search for the food, or enter it from the label.' },
};

export default function ScanScreen() {
  const { c } = useTheme();
  const p = useLocalSearchParams<{ date?: string; meal?: string; mode?: string; pickLabel?: string }>();
  const ctx = { date: param(p.date), meal: param(p.meal), mode: param(p.mode) === 'pick' ? ('pick' as const) : undefined, pickLabel: param(p.pickLabel) };
  const [permission, requestPermission] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>({ kind: 'scan' });
  const [torch, setTorch] = useState(false);
  const [manual, setManual] = useState('');
  const busy = useRef(false);
  const profile = useProfile();
  const diets = checkableDiets(profile.diet_prefs);
  const allergies = checkableAllergies(profile.allergies);
  // Web: the barcode reader (built in, or Forge's copy of zxing-wasm) must be ready before
  // the camera starts scanning. Native: always ready.
  const [scanner, setScanner] = useState<WebScanner | null>(isWeb ? null : { status: 'ready', engine: 'native' });
  const [scannerTry, setScannerTry] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraTry, setCameraTry] = useState(0);
  // Web: some browsers can't report the permission state; offer the prompt after a moment.
  const [permissionSlow, setPermissionSlow] = useState(false);
  const granted = !!permission?.granted;

  useEffect(() => {
    if (!isWeb || !granted) return;
    let alive = true;
    void prepareWebScanner().then((r) => alive && setScanner(r));
    return () => {
      alive = false;
    };
  }, [granted, scannerTry]);

  useEffect(() => {
    if (!isWeb || permission) return;
    const t = setTimeout(() => setPermissionSlow(true), 2500);
    return () => clearTimeout(t);
  }, [permission]);

  const lookup = async (raw: string) => {
    if (busy.current) return;
    const code = cleanBarcode(raw);
    if (code.length < 6) return;
    busy.current = true;
    haptic('success');
    const local = findFoodByBarcode(code);
    if (local) {
      nutritionNav.replaceFood(local.id, ctx);
      return;
    }
    const why = restrictedBarcode(code);
    if (why) {
      setPhase({ kind: 'restricted', code, why });
      return;
    }
    setPhase({ kind: 'looking', code });
    const r = await lookupOpenFoodFacts(code);
    if (r.status === 'found') setPhase({ kind: 'review', product: r.product });
    else if (r.status === 'not_found') setPhase({ kind: 'not_found', code });
    else setPhase({ kind: 'failed', code, message: r.message });
  };

  const rescan = () => {
    busy.current = false;
    setPhase({ kind: 'scan' });
  };

  const retry = (code: string) => {
    busy.current = false;
    void lookup(code);
  };

  const createManually = (code: string) => router.replace({ pathname: '/nutrition/custom', params: { barcode: code, ...Object.fromEntries(Object.entries(ctx).filter(([, v]) => v != null)) } });

  const manualEntry = (
    <Section title="Type the barcode" hint="The digits under the bars, e.g. 5000159484695.">
      <Row gap={space.sm} align="flex-start">
        <TextField
          value={manual}
          onChangeText={(t) => setManual(t.replace(/[^0-9]/g, ''))}
          keyboardType="number-pad"
          placeholder="Barcode"
          maxLength={14}
          containerStyle={{ flex: 1 }}
          returnKeyType="search"
          onSubmitEditing={() => void lookup(manual)}
          accessibilityLabel="Barcode number"
          hint={manual.length >= 8 && !isValidGtin(manual) ? 'Check the digits — this doesn’t look like a valid code.' : undefined}
        />
        <Button title="Look up" disabled={manual.length < 6} onPress={() => void lookup(manual)} />
      </Row>
    </Section>
  );

  let body: React.ReactNode;
  if (phase.kind === 'looking') {
    body = (
      <Card>
        <Row gap={space.md}>
          <ActivityIndicator color={c.accent} />
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">Looking up {phase.code}…</Text>
            <Text variant="small" tone="muted">
              Checking your foods, then Open Food Facts.
            </Text>
          </View>
        </Row>
      </Card>
    );
  } else if (phase.kind === 'review') {
    const missing = phase.product.missing.map((k) => NUTRIENT_LABELS[k].label.toLowerCase());
    const findings = foodFindings({ name: phase.product.name, facts: phase.product.facts, carbs: phase.product.per100.carbs }, { diets, allergies });
    body = (
      <Stack gap={space.md}>
        <Notice tone="success">Found on Open Food Facts. Check the values against the package before saving — community data can contain mistakes.</Notice>
        {missing.length > 0 && <Notice tone="warning">{`Not provided: ${missing.join(', ')}. Fill them in from the label if you can.`}</Notice>}
        <DietFindings findings={findings} diets={diets} allergies={allergies} subject="product" />
        <FoodForm
          initial={valuesFromProduct(phase.product)}
          submitLabel="Save & continue"
          note="Product data © Open Food Facts contributors, available under the Open Database License (ODbL)."
          onSubmit={(input) => {
            try {
              const id = saveFood({ ...input, source: 'off', sourceRef: `off:${phase.product.barcode}` });
              haptic('success');
              nutritionNav.replaceFood(id, ctx);
            } catch (e) {
              toast(e instanceof Error ? e.message : 'Could not save the food.');
            }
          }}
        />
        <Button title="Scan something else" variant="ghost" onPress={rescan} />
      </Stack>
    );
  } else if (phase.kind === 'not_found') {
    body = (
      <Card>
        <Stack gap={space.md}>
          <Icon name="help-buoy-outline" size={28} color={c.accent} />
          <Text variant="h3">No product found for {phase.code}</Text>
          <Text variant="small" tone="muted">
            Open Food Facts doesn’t know this barcode yet. Add it from the label — Forge remembers it next time you scan.
          </Text>
          <Button title="Enter from label" icon="create-outline" onPress={() => createManually(phase.code)} />
          <Button title="Scan again" variant="secondary" onPress={rescan} />
        </Stack>
      </Card>
    );
  } else if (phase.kind === 'restricted') {
    const t = RESTRICTED_TEXT[phase.why];
    body = (
      <Card>
        <Stack gap={space.md}>
          <Icon name="pricetag-outline" size={28} color={c.accent} />
          <Text variant="h3">{t.title}</Text>
          <Text variant="small" tone="muted">
            {`${phase.code}: ${t.body}`}
          </Text>
          {phase.why !== 'coupon' && (
            <Button
              title="Search foods"
              icon="search"
              onPress={() => router.replace({ pathname: '/nutrition/search', params: Object.fromEntries(Object.entries(ctx).filter(([, v]) => v != null)) as Record<string, string> })}
            />
          )}
          {phase.why !== 'coupon' && <Button title="Enter from label" variant="secondary" icon="create-outline" onPress={() => createManually('')} />}
          <Button title="Scan again" variant={phase.why === 'coupon' ? 'primary' : 'ghost'} onPress={rescan} />
        </Stack>
      </Card>
    );
  } else if (phase.kind === 'failed') {
    body = (
      <Card>
        <Stack gap={space.md}>
          <Notice tone="warning">{phase.message}</Notice>
          <Button title="Try again" icon="refresh" onPress={() => retry(phase.code)} />
          <Button title="Enter from label instead" variant="secondary" onPress={() => createManually(phase.code)} />
          <Button title="Scan again" variant="ghost" onPress={rescan} />
        </Stack>
      </Card>
    );
  } else if (isWeb && !webCameraSupported()) {
    body = (
      <Stack gap={space.md}>
        <Notice tone="info">This browser can’t open the camera here (it needs a secure https:// page and camera support). Type the barcode instead.</Notice>
        {manualEntry}
      </Stack>
    );
  } else if (!permission) {
    body = (
      <Stack gap={space.md}>
        {permissionSlow ? <Button title="Start camera" icon="camera" onPress={() => void requestPermission()} /> : <ActivityIndicator color={c.accent} style={{ marginVertical: space.xl }} />}
        {manualEntry}
      </Stack>
    );
  } else if (!permission.granted && isWeb && permission.status === 'denied') {
    body = (
      <Stack gap={space.md}>
        <Card>
          <Stack gap={space.md}>
            <Icon name="camera-outline" size={28} color={c.accent} />
            <Text variant="h3">Camera access is blocked</Text>
            <Text variant="small" tone="muted">
              Allow the camera for this site in your browser’s settings (on iPhone: Settings → Safari → Camera, or the “aA” menu → Website Settings), then try again. Only the barcode number is looked up — nothing is
              recorded or uploaded.
            </Text>
            <Button title="Try again" icon="refresh" variant="secondary" onPress={() => void requestPermission()} />
          </Stack>
        </Card>
        {manualEntry}
      </Stack>
    );
  } else if (!permission.granted) {
    body = (
      <Stack gap={space.md}>
        <Card>
          <Stack gap={space.md}>
            <Icon name="camera-outline" size={28} color={c.accent} />
            <Text variant="h3">Allow camera access to scan</Text>
            <Text variant="small" tone="muted">
              The camera is only used to read barcodes on this screen. Nothing is recorded or uploaded — only the barcode number is looked up.
            </Text>
            {permission.canAskAgain ? (
              <Button title="Allow camera" icon="camera" onPress={() => void requestPermission()} />
            ) : (
              <Button title="Open Settings" icon="settings-outline" onPress={() => void Linking.openSettings()} />
            )}
          </Stack>
        </Card>
        {manualEntry}
      </Stack>
    );
  } else if (cameraError) {
    body = (
      <Stack gap={space.md}>
        <Notice tone="warning">{cameraError}</Notice>
        <Button
          title="Try the camera again"
          icon="refresh"
          variant="secondary"
          onPress={() => {
            setCameraError(null);
            setCameraTry((n) => n + 1);
          }}
        />
        {manualEntry}
      </Stack>
    );
  } else if (!scanner || scanner.status !== 'ready') {
    body = (
      <Stack gap={space.md}>
        {scanner ? (
          <>
            <Notice tone="warning">{scanner.message}</Notice>
            {scanner.reason !== 'unsupported' && (
              <Button
                title="Try again"
                icon="refresh"
                variant="secondary"
                onPress={() => {
                  setScanner(null);
                  setScannerTry((n) => n + 1);
                }}
              />
            )}
          </>
        ) : (
          <Card>
            <Row gap={space.md}>
              <ActivityIndicator color={c.accent} />
              <Text variant="small" tone="muted" style={{ flex: 1 }}>
                Getting the barcode scanner ready…
              </Text>
            </Row>
          </Card>
        )}
        {manualEntry}
      </Stack>
    );
  } else {
    body = (
      <Stack gap={space.md}>
        <View style={{ borderRadius: radius.xl, overflow: 'hidden', backgroundColor: '#000', aspectRatio: 3 / 4, maxHeight: 460 }}>
          <CameraView
            key={cameraTry}
            style={{ flex: 1 }}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
            onBarcodeScanned={phase.kind === 'scan' ? (r) => void lookup(r.data) : undefined}
            onMountError={(e) => setCameraError(isWeb ? cameraErrorMessage(e) : e.message || 'The camera couldn’t start.')}
            accessibilityLabel="Camera viewfinder for barcode scanning"
          />
          <View pointerEvents="none" style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: '78%', height: 150, borderRadius: radius.lg, borderWidth: 2, borderColor: c.accent }} />
            <Text variant="smallStrong" color="#fff" style={{ marginTop: space.md, textShadowColor: '#000', textShadowRadius: 4 }}>
              Line the barcode up inside the frame
            </Text>
          </View>
          <View style={{ position: 'absolute', right: space.sm, top: space.sm }}>
            <IconButton name={torch ? 'flashlight' : 'flashlight-outline'} label={torch ? 'Turn torch off' : 'Turn torch on'} color="#fff" bg="rgba(0,0,0,0.45)" onPress={() => setTorch((t) => !t)} />
          </View>
        </View>
        {manualEntry}
        <Text variant="caption" tone="faint">
          Barcode lookups use Open Food Facts and need an internet connection. Foods you’ve scanned before are found offline.
        </Text>
      </Stack>
    );
  }

  return (
    <Screen close title={phase.kind === 'review' ? 'Check & save' : 'Scan barcode'} largeTitle={false}>
      {body}
    </Screen>
  );
}
