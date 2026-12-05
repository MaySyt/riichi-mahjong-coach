import * as tiles from '../app/engine/tiles.js';
import * as shanten from '../app/engine/shanten.js';
import * as waits from '../app/engine/waits.js';
import * as agari from '../app/engine/agari.js';
import * as yaku from '../app/engine/yaku.js';
import * as fu from '../app/engine/fu.js';
import * as score from '../app/engine/score.js';
import * as furiten from '../app/engine/furiten.js';
import * as shape from '../app/engine/shape.js';
import * as rules from '../app/engine/rules.js';

console.log('tiles exports', Object.keys(tiles).length);
console.log('shanten exports', Object.keys(shanten).length);
console.log('waits exports', Object.keys(waits).length);
console.log('agari exports', Object.keys(agari).length);
console.log('yaku exports', Object.keys(yaku).length);
console.log('fu exports', Object.keys(fu).length);
console.log('score exports', Object.keys(score).length);
console.log('furiten exports', Object.keys(furiten).length);
console.log('shape exports', Object.keys(shape).length);
console.log('rules exports', Object.keys(rules).length);

const h = tiles.parseHand('123456m789p11s234s');
console.log('hand', tiles.handToStr(h), 'total', tiles.totalTiles(h));
console.log('shanten', shanten.shanten(h));
