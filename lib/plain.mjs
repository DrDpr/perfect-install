// Agents: no TUI. 'plain' prints one line per step change; 'json' prints one JSON object per event.
export function plainReporter(mode, verbose) {
  return (e) => {
    if (e.event === 'log' && !verbose) return;
    if (mode === 'json') { process.stdout.write(JSON.stringify(e) + '\n'); return; }
    if (e.event === 'step') {
      if (e.status === 'start') return;
      console.log(`step ${e.step} ${e.status}${e.detail ? ': ' + e.detail : ''}`);
      if (e.tail) for (const l of e.tail) console.log(`  | ${l}`);
    } else if (e.event === 'app') {
      const f = ['name', 'version', 'bin', 'commit', 'builtAgo', 'running', 'installed', 'replaces'].filter((k) => e[k] !== undefined && e[k] !== null);
      console.log('app ' + f.map((k) => `${k}=${JSON.stringify(e[k])}`).join(' '));
    } else if (e.event === 'log') console.log(`  | ${e.line}`);
    else if (e.event === 'result') console.log(`result ${e.ok ? 'ok' : 'failed'} code=${e.code}: ${e.message}`);
  };
}
