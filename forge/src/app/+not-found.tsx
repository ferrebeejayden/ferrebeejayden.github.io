/**
 * An address Forge doesn't have (an old or mistyped link): say so in Forge's own look and offer
 * the way back, instead of the router's developer page.
 */
import { router, usePathname } from 'expo-router';

import { EmptyState, Screen } from '@/ui/layout';

export default function NotFound() {
  const path = usePathname();
  return (
    <Screen title="Page not found" back={router.canGoBack()}>
      <EmptyState
        icon="compass-outline"
        title="This page doesn’t exist"
        message={`Nothing lives at ${path}. It may be an old link, or a page that moved. Your data is safe.`}
        action="Go to Home"
        onAction={() => router.replace('/')}
      />
    </Screen>
  );
}
