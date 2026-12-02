import { CameraView, useCameraPermissions, type BarcodeType } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, View } from 'react-native';

import { cleanBarcode, isValidGtin, type ParsedProduct } from '@/core/nutrition/foodApis';
import { NUTRIENT_LABELS } from '@/core/nutrition/servings';
import { findFoodByBarcode, saveFood } from '@/db/repos/nutrition';
import { Notice } from '@/features/nutrition/components';
import { FoodForm, valuesFromProduct } from '@/features/nutrition/FoodForm';
import { lookupOpenFoodFacts } from '@/features/nutrition/lookup';
import { nutritionNav, param } from '@/features/nutrition/nav';
import { haptic } from '@/services/haptics';
import { TextField, toast } from '@/ui/inputs';
import { Screen, Section } from '@/ui/layout';
import { Button, Card, Icon, IconButton, Row, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { radius, space } from '@/ui/tokens';

const BARCODE_TYPES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e'];

type Phase =
  | { kind: 'scan' }
  | { kind: 'looking'; code: string }
  | { kind: 'review'; product: ParsedProduct }
  | { kind: 'not_found'; code: string }
  | { kind: 'failed'; code: string; message: string };

export default function ScanScreen() {
  const { c } = useTheme();
  const p = useLocalSearchParams<{ date?: string; meal?: string; mode?: string; pickLabel?: string }>();
  const ctx = { date: param(p.date), meal: param(p.meal), mode: param(p.mode) === 'pick' ? ('pick' as const) : undefined, pickLabel: param(p.pickLabel) };
  const [permission, requestPermission] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>({ kind: 'scan' });
  const [torch, setTorch] = useState(false);
  const [manual, setManual] = useState('');
  const busy = useRef(false);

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
        <TextField value={manual} onChangeText={(t) => setManual(t.replace(/[^0-9]/g, ''))} keyboardType="number-pad" placeholder="Barcode" maxLength={14} containerStyle={{ flex: 1 }} returnKeyType="search" onSubmitEditing={() => void lookup(manual)} accessibilityLabel="Barcode number" hint={manual.length >= 8 && !isValidGtin(manual) ? 'Check the digits — this doesn’t look like a valid code.' : undefined} />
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
    body = (
      <Stack gap={space.md}>
        <Notice tone="success">Found on Open Food Facts. Check the values against the package before saving — community data can contain mistakes.</Notice>
        {missing.length > 0 && <Notice tone="warning">{`Not provided: ${missing.join(', ')}. Fill them in from the label if you can.`}</Notice>}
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
  } else if (!permission) {
    body = <ActivityIndicator color={c.accent} style={{ marginTop: space.xxl }} />;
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
            {permission.canAskAgain ? <Button title="Allow camera" icon="camera" onPress={() => void requestPermission()} /> : <Button title="Open Settings" icon="settings-outline" onPress={() => void Linking.openSettings()} />}
          </Stack>
        </Card>
        {manualEntry}
      </Stack>
    );
  } else {
    body = (
      <Stack gap={space.md}>
        <View style={{ borderRadius: radius.xl, overflow: 'hidden', backgroundColor: '#000', aspectRatio: 3 / 4, maxHeight: 460 }}>
          <CameraView style={{ flex: 1 }} facing="back" enableTorch={torch} barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }} onBarcodeScanned={phase.kind === 'scan' ? (r) => void lookup(r.data) : undefined} accessibilityLabel="Camera viewfinder for barcode scanning" />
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
