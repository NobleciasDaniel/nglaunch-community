import { realpathSync } from 'node:fs';
import { FsFileSource } from '@nglaunch/core';
import { scan } from '@nglaunch/engine';

const dir = realpathSync(process.argv[2]!);
const { result } = await scan({
  source: new FsFileSource(dir),
  edition: 'community',
  command: 'doctor',
  redactRoot: dir,
});
for (const f of result.findings)
  console.log(
    f.ruleId,
    f.severity,
    f.confidence,
    f.status,
    '|',
    f.title,
    '\n   ',
    f.message.slice(0, 220),
    '\n   ev:',
    f.evidence
      .map((e) => e.excerpt ?? e.path)
      .slice(0, 3)
      .join(' || ')
      .slice(0, 250),
  );
console.log(result.summary, result.coverage.map((c) => `${c.analysis}:${c.status}`).join(' '));
