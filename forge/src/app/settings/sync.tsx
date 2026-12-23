/** The earlier Backup & sync screen: its address now opens Account (old links and bookmarks). */
import { Redirect } from 'expo-router';

export default function SyncSettings() {
  return <Redirect href="/account" />;
}
