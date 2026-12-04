## Overview

Autocomplete turns the letters typed so far into a short list of likely searches, fast enough to keep up with typing, so every lookup has to be cheap. It is a prefix lookup in an index built for that, ranked by how often each term was searched, with the client and a cache cutting the number of requests.

## How it works

- **Prefix lookup:** The index holds every suggestible term in a structure that walks the typed letters, such as a trie or the weighted finite-state transducer (FST) behind Elasticsearch's completion suggester, so only terms starting with the prefix are read. In this example "c" matches 11 terms, "ca" 9, "cac" 4, "cach" 3 and "cache" 2. Prefixes are normalised first: lower case, trimmed, and often with accents folded.
- **Ranked by popularity:** Each term carries a weight, usually how often it was searched recently. The index returns the matching terms by weight and stops at the limit: for "ca" with a limit of 5, that is cat, car, cache, card, cassandra. A daily job recounts the search log and rebuilds the index with new weights.
- **Fewer requests:** The search box waits until the user pauses, 150 ms in this example, before asking; typing "cache" with one pause sends 2 requests instead of 5. One- and two-letter prefixes are few and very busy, so their answers are cached and the index only sees longer prefixes.
- **Fresh and safe suggestions:** Suggestions are shown to everyone, so a blocklist removes offensive, private or legally sensitive terms before indexing, and a term is only suggested once enough different people have searched for it. Deleted documents must disappear from suggestions too; Elasticsearch's completion suggester never shows them.

## Try it

1. Press play at the defaults: 2 letters typed, a limit of 5 suggestions. Short prefixes are answered from the prefix cache, the longer ones by the completion index. **Matching terms** reads 9 and **Suggestions returned** reads 5.
2. Set **Letters typed** to 4 and keep **Suggestion limit** at 5. More requests go past the cache to the index. **Matching terms** falls to 3 and **Suggestions returned** reads 3.
3. Set **Letters typed** to 2 and **Suggestion limit** to 8. **Suggestions returned** rises to 8 while **Matching terms** stays at 9.

## Sources

- [Suggester examples (Elasticsearch reference)](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/search-suggesters): completion suggester data structures are fast to look up, costly to build and stored in memory; size defaults to 5; skip_duplicates defaults to false; fuzzy defaults fuzziness AUTO, transpositions true, min_length 3, prefix_length 1; weights rank suggestions; documents once deleted are never shown
- [Completion field type (Elasticsearch reference)](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/completion): analyzer simple by default; max_input_length defaults to 50 UTF-16 code points
- [Lucene CompletionPostingsFormat (source)](https://github.com/apache/lucene/blob/main/lucene/suggest/src/java/org/apache/lucene/search/suggest/document/CompletionPostingsFormat.java): document suggestions are served from a weighted FST per suggest field
