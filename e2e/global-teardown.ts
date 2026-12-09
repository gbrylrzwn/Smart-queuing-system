import { execSync } from 'child_process';
import fs from 'fs';
import { API, SERVER_DIR, STATE_PATH, loadState } from './helpers';

export default async function globalTeardown(): Promise<void> {
  if (fs.existsSync(STATE_PATH)) {
    try {
      const state = loadState();
      if (state.admin?.token) {
        await fetch(`${API}/admin/settings`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${state.admin.token}`,
          },
          body: JSON.stringify({
            maintenanceMode: Boolean(state.originalSettings?.maintenanceMode),
            launchFreezeMode: Boolean(state.originalSettings?.launchFreezeMode),
          }),
        });
      }
    } catch (error) {
      console.error('[qa-teardown] could not restore system settings', error);
    }
  }

  execSync('npx ts-node --transpile-only src/scripts/qaCleanup.ts purge', {
    cwd: SERVER_DIR,
    stdio: 'inherit',
  });
}
