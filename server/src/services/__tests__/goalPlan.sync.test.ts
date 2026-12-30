import fs from 'fs';
import path from 'path';

// The plan maths lives in both packages, which share no code. They must stay the same file.
it('client/src/utils/goalPlan.ts is a copy of server/src/services/goalPlan.ts', () => {
  const read = (file: string) =>
    fs.readFileSync(path.join(__dirname, '../../../..', file), 'utf-8').replace(/\r\n/g, '\n');
  expect(read('client/src/utils/goalPlan.ts')).toBe(read('server/src/services/goalPlan.ts'));
});
