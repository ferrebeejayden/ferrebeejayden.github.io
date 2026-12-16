import { router } from 'expo-router';
import { Linking } from 'react-native';

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { DEMO_IMAGE_SOURCES, demoImageIds } from '@/data/exercises/demoImages';
import { toneColor } from '@/features/profile/settingsGroups';
import { InfoSection } from '@/features/settings/ui';
import { APP_VERSION, BUILD_ID } from '@/services/version';
import { Group, ListRow, Screen } from '@/ui/layout';
import { Card, Stack, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';
import { space } from '@/ui/tokens';

const open = (url: string) => () => void Linking.openURL(url);
const EK = DEMO_IMAGE_SOURCES.everkinetic;

export default function About() {
  const { c } = useTheme();
  const tone = toneColor(c, 'muted');
  return (
    <Screen back title="About & privacy" subtitle="How Forge handles your data, and where its data comes from">
      <Card>
        <Stack gap={space.xs}>
          <Text variant="h2">Forge</Text>
          <Text variant="small" tone="muted">
            Version {APP_VERSION} · build {BUILD_ID} · exercise library v{EXERCISE_LIBRARY_VERSION} ({EXERCISES.length} exercises)
          </Text>
        </Stack>
      </Card>

      <InfoSection icon="lock-closed-outline" iconColor={tone} title="Privacy">
        <Stack gap={space.sm}>
          <Text variant="small">• Your data is stored on this device in a local database. Tracking works offline; food search, barcode lookup, sync, Friends and the optional AI assistant need a connection.</Text>
          <Text variant="small">• Health information is never sold, shared with advertisers or used for advertising.</Text>
          <Text variant="small">• Apple Health / Health Connect data is read only for the types you approve, and only used inside Forge.</Text>
          <Text variant="small">• Cloud backup and sync are off unless you turn them on. Synced data is tied to your account and protected by row-level security.</Text>
          <Text variant="small">• The AI assistant is optional and off by default. It only receives the data categories you allow, through Forge's server. AI provider keys are never stored in the app.</Text>
          <Text variant="small">• You can export or permanently delete all of your data from Profile → Export & import.</Text>
        </Stack>
      </InfoSection>

      <InfoSection icon="medkit-outline" iconColor={tone} title="Health & safety">
        <Text variant="small" tone="muted">
          Forge is a fitness and nutrition tracker, not a medical device. Calorie targets, energy expenditure, estimated 1RM, readiness and body-fat figures are estimates. Nothing in the app diagnoses or treats any
          condition. Talk to a qualified professional before major changes to diet or training, especially if you are pregnant, have a medical condition, an injury or a history of disordered eating.
        </Text>
      </InfoSection>

      <InfoSection icon="library-outline" iconColor={tone} title="Data sources">
        <Group>
          <ListRow
            subtitleLines={0}
            title="Reference foods"
            subtitle="TempoLife tempo-food-db (CC BY 4.0), values from USDA FoodData Central SR Legacy (public domain). Modified: subset, unit conversion, de-duplication."
            onPress={open('https://creativecommons.org/licenses/by/4.0/')}
          />
          <ListRow
            subtitleLines={0}
            title="Barcode lookups"
            subtitle="Open Food Facts (ODbL / Database Contents Licence). Community data, so check labels."
            onPress={open('https://world.openfoodfacts.org/terms-of-use')}
          />
          <ListRow title="Online food search" subtitle="USDA FoodData Central API (public domain)." onPress={open('https://fdc.nal.usda.gov/')} />
          <ListRow subtitleLines={0} title="Exercise library" subtitle="Written for Forge. Instructions are general guidance, not physiotherapy or medical advice." />
          <ListRow
            subtitleLines={0}
            title="Exercise illustrations"
            subtitle={`${demoImageIds().length} exercises in the web app: ${EK.name} by ${EK.author} (${EK.licence}). Changes: cropped, resized and converted to WebP; the adapted images are shared under the same licence. Each was checked against the exercise's steps. ${EK.name} does not endorse Forge. Tap for the full credits, including video links.`}
            onPress={() => router.push('/settings/credits')}
            accessibilityLabel="Exercise illustrations and video links: open the demonstration credits"
          />
          <ListRow title={`Illustration licence (${EK.licence})`} subtitle="Creative Commons Attribution-ShareAlike 4.0" onPress={open(EK.licenceUrl)} />
        </Group>
      </InfoSection>
    </Screen>
  );
}
