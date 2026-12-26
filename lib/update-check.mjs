// Started detached by update.mjs: asks pfi's own remote for its newest release and writes it down for the next run.
import { lookUp, readCheck, writeCheck } from './update.mjs';

const last = readCheck();
writeCheck(lookUp(process.argv[2]) ?? last.latest ?? null, last.checked ?? Date.now());
