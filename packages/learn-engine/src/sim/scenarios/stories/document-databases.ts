import type { Story } from '../systemDesignStories'

// MongoDB holding shop.orders: one document per order, a 2 KiB header and x embedded line items of y KiB each.
// The order page reads the whole document by _id (2 + x * y KiB back); the history list projects the items away
// (2 KiB back); a checkout change is one updateOne on one document, so one oplog entry reaches the secondary; the
// catalogue changes a referenced product without touching any order. Same numbers as the lesson text
// (tools/rollout/document-databases.py).
const HEADER = 2
const order = (i: number) => 1042 + i

const story: Story = {
  flows: [
    {
      hops: ['page', 'api', 'primary'],
      color: 'request',
      times: () => 2,
      tag: 'findOne _id',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.value} KiB`,
      log: { node: 'primary', line: (r, i) => `shop.orders find {_id: ${order(i)}} planSummary: EXPRESS_IXSCAN { _id: 1 } keysExamined:1 docsExamined:1 nreturned:1 (${HEADER} + ${r.x} x ${r.y} = ${r.value} KiB)` },
    },
    {
      hops: ['page', 'api', 'primary'],
      color: 'request',
      times: () => 1,
      tag: '{items: 0}',
      back: true,
      backColor: 'hit',
      backTag: `${HEADER} KiB each`,
      log: { node: 'api', line: () => `db.orders.find({customerId: 77}, {items: 0}).limit(20) -> 20 docs, ${HEADER} KiB each` },
    },
    {
      hops: ['api', 'primary'],
      color: 'request',
      times: () => 1,
      tag: '$push + $inc',
      back: true,
      backColor: 'hit',
      backTag: 'nModified 1',
      log: { node: 'primary', line: (r) => `shop.orders update {_id: ${order(0)}} {$push: {items}, $inc: {totalPence: 350}} nModified:1 (items ${r.x} -> ${r.x + 1})` },
    },
    {
      hops: ['primary', 'secondary'],
      color: 'sync',
      times: () => 1,
      tag: 'oplog: 1 op',
      log: { node: 'secondary', line: () => `oplog apply {op: "u", ns: "shop.orders", o2: {_id: ${order(0)}}} 1 entry` },
    },
    {
      hops: ['catalogue', 'primary'],
      color: 'request',
      times: () => 1,
      tag: 'price change',
      back: true,
      backColor: 'hit',
      backTag: '1 product',
      log: { node: 'catalogue', line: () => `shop.products update {sku: "MUG-12"} {$set: {pricePence: 1100}} nModified:1, orders changed: 0` },
    },
  ],
  readings: [
    { node: 'page', label: 'Items', value: (r) => r.x },
    { node: 'api', label: 'Header KiB', value: () => HEADER },
    { node: 'primary', label: 'Full read KiB', value: (r) => r.value },
    { node: 'secondary', label: 'Oplog ops', value: () => 1 },
    { node: 'catalogue', label: 'Orders changed', value: () => 0 },
  ],
  config: {
    node: 'primary',
    path: 'shop.orders (one document)',
    text: (r) => [
      `{`,
      `  _id: 1042, customerId: 77, status: "open",`,
      `  totalPence: 8640, shipTo: { ... },        // ${HEADER} KiB header`,
      `  items: [ /* ${r.x} line items of ${r.y} KiB */ ]`,
      `}`,
      `// findOne by _id: ${HEADER} + ${r.x} x ${r.y} = ${r.value} KiB`,
      `// find with {items: 0}: ${HEADER} KiB`,
      `// max BSON document size: 16 MiB`,
    ].join('\n'),
  },
}

export default story
