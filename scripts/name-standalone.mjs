/* Names the single-file build after the app. */
import { renameSync } from 'node:fs';

renameSync('dist-standalone/index.html', 'dist-standalone/Master Mission Planner.html');
