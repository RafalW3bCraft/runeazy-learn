## Overview

Serialization turns a value in memory into bytes that another program can decode. JSON writes field names and numbers as text; Protocol Buffers writes a small numeric tag and binary integers; Avro writes only the values, in schema order, so the reader needs the writer’s schema. Here an API server publishes batches of request latencies to a Kafka topic and a metrics consumer decodes them: four samples of 150 µs are 28 bytes in JSON and 10 in Protobuf or Avro.

## How it works

- **Field names or field numbers:** JSON repeats every field name as text in every message, so `{"values":[150,150,150,150]}` is 28 bytes. Protobuf replaces the name with a tag: the field number shifted left three bits plus a wire type, so field 1, length-delimited, is the single byte `0a`. Field numbers 1 to 15 take one byte, 16 and up take two. Avro writes no names or tags at all: fields follow the schema’s order.
- **Varints:** Protobuf and Avro write integers as base-128 varints: seven bits per byte, lowest group first, top bit set while more bytes follow. 150 is `96 01`; up to 127 fits in one byte, up to 16,383 in two, and 1,000,000 needs three (`c0 84 3d`). Avro zigzag-encodes a `long` first, so 150 is written as 300 (`ac 02`) and its one-byte limit is 63. Four values of 1,000,000 are 14 bytes in Protobuf and 44 in JSON.
- **Schemas on the wire:** A Protobuf reader is generated from the same `.proto` file as the writer, so nothing extra travels. An Avro reader needs the exact writer schema: a Kafka producer using Schema Registry registers it once, then prefixes every record with 5 bytes, a magic byte `00` and a 4-byte schema id. The consumer fetches the schema by id the first time and caches it, which is why four Avro samples are 10 bytes of payload but a 15-byte record value.
- **Changing a schema safely:** Protobuf identifies fields by number: add fields with new numbers, never reuse or renumber one, and mark removed numbers `reserved`. Old readers skip fields they do not know. Avro resolves the writer schema against the reader’s, so added or removed fields need defaults. Schema Registry checks each new version against the subject’s compatibility mode (BACKWARD by default) and rejects a breaking one with HTTP 409.

## Try it

1. Press play at the defaults: 4 samples of 150 µs, JSON. Records go from the API server through Kafka to the metrics consumer, and the registry is never asked. **Wire bytes** reads 28 and **Bytes per value** 7.0.
2. Set **Wire format** to Protobuf. The same records shrink: **Wire bytes** reads 10 and **Bytes per value** 2.5. The consumer still decodes four values.
3. Set **Wire format** to Avro. First the API server registers its schema and the consumer fetches it once, then every later record decodes from its cache. **Wire bytes** is 10 but **Record value** on Kafka is 15.

## Sources

- [Protocol Buffers: encoding](https://protobuf.dev/programming-guides/encoding/)
- [Protocol Buffers: updating a message type](https://protobuf.dev/programming-guides/proto3/#updating)
- [Apache Avro 1.12 specification: binary encoding and schema resolution](https://avro.apache.org/docs/1.12.0/specification/)
- [Confluent Schema Registry: wire format](https://docs.confluent.io/platform/current/schema-registry/fundamentals/serdes-develop/index.html#wire-format)
- [Protocol Buffers: overview](https://protobuf.dev/overview/): open sourced in 2008; used at Google for inter-server communication and archival storage
- [Protocol Buffers v3.5.0 release notes (2017-11-13)](https://github.com/protocolbuffers/protobuf/releases/tag/v3.5.0): unknown fields preserved in proto3 for most language implementations
- [Confluent Schema Registry API reference](https://docs.confluent.io/platform/current/schema-registry/develop/api.html): POST /subjects/{subject}/versions returns 409 for an incompatible schema
- [Confluent: Schema Evolution and Compatibility](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html): BACKWARD is the default compatibility mode
- [Go encoding/binary: AppendUvarint](https://pkg.go.dev/encoding/binary#AppendUvarint): the varint loop shown in the lesson
