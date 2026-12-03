import Constants from 'expo-constants';
import { Linking } from 'react-native';

import { EXERCISES, EXERCISE_LIBRARY_VERSION } from '@/data/exercises';
import { Group, ListRow, Screen, Section } from '@/ui/layout';
import { Card, Stack, Text } from '@/ui/primitives';
import { space } from '@/ui/tokens';

const open = (url: string) => () => void Linking.openURL(url);

export default function About() {
  const version = Constants.expoConfig?.version ?? '1.0.0';
  return (
    <Screen back title="About & privacy">
      <Card>
        <Stack gap={space.xs}>
          <Text variant="h2">Forge</Text>
          <Text variant="small" tone="muted">
            Version {version} · exercise library v{EXERCISE_LIBRARY_VERSION} ({EXERCISES.length} exercises)
          </Text>
        </Stack>
      </Card>

      <Section title="Privacy">
        <Stack gap={space.sm}>
          <Text variant="small">• Your data is stored on this device in a local database. The app works fully offline.</Text>
          <Text variant="small">• Health information is never sold, shared with advertisers or used for advertising.</Text>
          <Text variant="small">• Apple Health / Health Connect data is read only for the types you approve, and only used inside Forge.</Text>
          <Text variant="small">• Cloud backup and sync are off unless you turn them on. Synced data is tied to your account and protected by row-level security.</Text>
          <Text variant="small">• The AI assistant is optional and off by default. It only receives the data categories you allow, through Forge's server — AI provider keys are never stored in the app.</Text>
          <Text variant="small">• You can export or permanently delete all of your data from Settings → Export & import.</Text>
        </Stack>
      </Section>

      <Section title="Health & safety">
        <Text variant="small" tone="muted">
          Forge is a fitness and nutrition tracker, not a medical device. Calorie targets, energy expenditure, estimated 1RM, readiness and body-fat figures are estimates. Nothing in the app diagnoses or treats any
          condition. Talk to a qualified professional before major changes to diet or training, especially if you are pregnant, have a medical condition, an injury or a history of disordered eating.
        </Text>
      </Section>

      <Section title="Data sources">
        <Group>
          <ListRow
            subtitleLines={0}
            title="Reference foods"
            subtitle="TempoLife tempo-food-db (CC BY 4.0), values from USDA FoodData Central SR Legacy (public domain). Modified: subset, unit conversion, de-duplication."
            onPress={open('https://creativecommons.org/licenses/by/4.0/')}
          />
          <ListRow subtitleLines={0} title="Barcode lookups" subtitle="Open Food Facts (ODbL / Database Contents Licence). Community data — check labels." onPress={open('https://world.openfoodfacts.org/terms-of-use')} />
          <ListRow title="Online food search" subtitle="USDA FoodData Central API (public domain)." onPress={open('https://fdc.nal.usda.gov/')} />
          <ListRow subtitleLines={0} title="Exercise library" subtitle="Written for Forge. Instructions are general guidance, not physiotherapy or medical advice." />
        </Group>
      </Section>
    </Screen>
  );
}
