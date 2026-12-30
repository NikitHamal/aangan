// What the teacher is told about drawing: what the rows of each kind look like, and the pictures there are. draw.js reads the rows.
/** What a drawing of each kind is made of. The teacher is told this, and told again when he got it wrong. */
export const HOW = {
  flow: 'Boxes joined by arrows, for steps, causes and parts: Seed -> Plant -> Fruit. Words on an arrow: Sea ->|heat| Vapour. A name that ends in ? is a decision. Rows can share names. A | B | C are boxes without arrows',
  cycle: 'The same, going round: Sea -> Vapour -> Cloud -> Rain',
  tree: 'Kinds and parts of a thing. Rows moved in by two spaces belong to the row above',
  sentence: 'The parts of a sentence in order, each with what it is: They = subject | eat = verb | rice = object',
  table: 'Cells between |, first the headings. Also for comparing',
  timeline: 'When: what happened',
  numberline: '0 10 for from and to, then: dot 3 name, jump 3 7 +4, shade 2 5',
  graph: 'y = x^2 - 3 or another rule, and if needed: x -5 5, y -4 6, point 2 1 A, line 0 0 3 4',
  bars: 'Name: number unit', pie: 'Name: number', fraction: '3/4 | 1 1/2',
  shape: 'triangle ABC, right triangle ABC, rectangle ABCD, circle O, angle ABC, cuboid, cylinder, cone, sphere or another, then a row for each size: AB = 5 cm, B = 90°, radius = 7 cm, height = 4 cm',
  sketch: 'Only if nothing else fits. On a field 100 wide and 60 high, y downwards, one per row: box x y w h words, circle x y r words, line x1 y1 x2 y2, arrow x1 y1 x2 y2 words, dash, curve x1 y1 x2 y2 x3 y3, poly x1 y1 x2 y2 x3 y3, dot x y name, text x y words, or a picture: sun x y size words',
};
/** What the teacher can do to things that are on the board: one per row, a thing is named by the words on it. */
export const DEEDS = 'circle Cloud | underline Cloud | cross Cloud | tick Cloud | note Cloud: words written beside it | arrow Cloud -> River: words (a name that is not there yet is added beside the other) | line A -- C | colour Cloud red | change Cloud: Dark cloud | move Cloud: below Rain, or left, right, up, down | erase Cloud, erase Sea -> Cloud for one arrow, or erase marks';
/** The names in pictures.js. */
export const PICTURES = 'sun moon star cloud rain storm snow wind rainbow drop water mountain tree pine leaf plant flower wheat fish bird cat dog rabbit turtle bug worm snail egg bone house school building hospital shop tractor car bus motorbike plane ship rocket train person people baby heart brain eye ear hand book pencil ruler calculator clock calendar earth map flag bulb battery plug lightning fire thermometer magnet atom flask microscope telescope tube scale gear hammer key lock coins basket apple carrot cup bowl spoon milk phone laptop camera ball trophy bell letter orbit satellite recycle factory umbrella glasses shirt gift dna pill syringe bed door lamp tv radio'.split(' ');
