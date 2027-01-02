import { describe, rankWeb, webCore } from '../src/web/nativeCore.ts';

const rows = ['Wind', 'Solar wind', 'Solar wind'].map((title, i) => ({
  title,
  id: i ? 'https://example.org/b' : 'https://example.org/a',
  authors: [],
  hasFullText: false,
  source: 'searxng',
}));
const result = rankWeb('solar wind', rows);
let native = false;
try {
  native = webCore().rank('solar', '[["a","sun",""],["b","solar",""]]')[0] === 1;
} catch {}
console.log({ ...describe(), native, ranked: result.length, top: result[0]?.title });
if (native && (result.length !== 2 || result[0]?.title !== 'Solar wind'))
  throw Error('Ranking failed');
