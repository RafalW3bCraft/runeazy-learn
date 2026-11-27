## Overview

A document database stores each record as a nested document, so an aggregate the application reads and writes as a unit, such as an order and its line items, can live in one place. MongoDB stores documents as BSON in collections, reads one by _id with a single index lookup, and makes every write to one document atomic. The design work is choosing the document boundary: embed what is read and changed together, reference what grows without limit or is shared.

## How it works

- **Embed what you read together:** The order page needs the order and all its items, so shop.orders keeps them in one document: a 2 KiB header and 8 line items of 1 KiB, each a snapshot of the product as it was sold. One findOne by _id returns 10 KiB with no join and no second query.
- **A read returns the whole document:** Without a projection MongoDB sends every field: 2 + 8 x 1 = 10 KiB, growing with each item. The order history list needs only headers, so it asks for `{items: 0}` and gets 2 KiB per order. A projection cuts bytes on the wire; the server still loads the whole document into its cache.
- **One document, one atomic write:** Adding an item, raising the total and changing the status is one updateOne on one document, and MongoDB applies it all or not at all, with no transaction. It is one entry in the oplog, so a secondary applies it as one change. A change across several documents needs a multi-document transaction.
- **Reference what grows or is shared:** A BSON document can be at most 16 MiB, and an array that grows forever makes every read bigger until writes fail. Customers have many orders, so orders reference the customer by id rather than living inside it: embedded 10 KiB orders would fill a customer document after 1,638 orders. Products are shared by many orders, so they live in shop.products and a price change updates one document.

## Try it

1. Press play at the defaults: 8 embedded items of 1 KiB. The page reads the order by _id and gets the whole document back; the history list gets headers only; each checkout change is one oplog entry. **Full read KiB** reads 10 and **Header KiB** reads 2.
2. Set **Item size KiB** to 4 and keep **Embedded items** at 8. **Full read KiB** rises to 34, while **Header KiB** stays at 2.
3. Set **Embedded items** to 16 and **Item size KiB** to 1. **Full read KiB** reads 18 and **Oplog ops** stays at 1 per change.

## Sources

- [MongoDB manual: embedded data versus references](https://www.mongodb.com/docs/manual/data-modeling/concepts/embedding-vs-references/)
- [MongoDB manual: atomicity and transactions](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/)
- [MongoDB manual: project fields to return from a query](https://www.mongodb.com/docs/manual/tutorial/project-fields-from-query-results/)
- [MongoDB manual: limits and thresholds (BSON document size)](https://www.mongodb.com/docs/manual/reference/limits/)
- [MongoDB manual: replica set oplog](https://www.mongodb.com/docs/manual/core/replica-set-oplog/)
