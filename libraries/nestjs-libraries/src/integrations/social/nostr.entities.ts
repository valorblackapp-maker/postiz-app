import { nip19 } from 'nostr-tools';

export interface ParsedNostrContent {
  content: string;
  tags: string[][];
}

// Matches optional `nostr:` prefix followed by a NIP-19 bech32 entity.
// Negative lookbehind avoids rewriting entities embedded inside URLs or paths
// (e.g. https://primal.net/e/note1...).
const NOSTR_ENTITY_RE =
  /(?<![A-Za-z0-9_/:])(nostr:)?((?:npub|nprofile|note|nevent|naddr)1[023456789acdefghjklmnpqrstuvwxyz]+)/gi;

function addUniqueTag(tags: string[][], seen: Set<string>, tag: string[]): void {
  const key = JSON.stringify(tag);
  if (!seen.has(key)) {
    seen.add(key);
    tags.push(tag);
  }
}

function trimTrailingEmpty(parts: string[]): string[] {
  const out = [...parts];
  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }
  return out;
}

/**
 * Detects NIP-19 Nostr identifiers (`npub1...`, `nprofile1...`, `note1...`,
 * `nevent1...`, `naddr1...`, with or without `nostr:` prefix), normalizes
 * valid bare references to `nostr:<bech32>` (NIP-27), and builds deduplicated
 * NIP-10/NIP-19/NIP-27 event tags. Invalid bech32 strings are left untouched.
 */
export function parseNostrEntities(input: string): ParsedNostrContent {
  const tags: string[][] = [];
  const seen = new Set<string>();

  const content = input.replace(NOSTR_ENTITY_RE, (fullMatch, prefix: string | undefined, rawEntity: string) => {
    const bech32 = rawEntity.toLowerCase();
    let decoded: ReturnType<typeof nip19.decode>;
    try {
      decoded = nip19.decode(bech32);
    } catch {
      return fullMatch;
    }

    switch (decoded.type) {
      case 'npub':
        addUniqueTag(tags, seen, ['p', decoded.data]);
        break;
      case 'nprofile': {
        const relay = decoded.data.relays?.[0] ?? '';
        addUniqueTag(tags, seen, trimTrailingEmpty(['p', decoded.data.pubkey, relay]));
        break;
      }
      case 'note':
        addUniqueTag(tags, seen, ['q', decoded.data]);
        break;
      case 'nevent': {
        const relay = decoded.data.relays?.[0] ?? '';
        const author = decoded.data.author ?? '';
        addUniqueTag(tags, seen, trimTrailingEmpty(['q', decoded.data.id, relay, author]));
        if (author) {
          addUniqueTag(tags, seen, ['p', author]);
        }
        break;
      }
      case 'naddr': {
        const relay = decoded.data.relays?.[0] ?? '';
        const coord = `${decoded.data.kind}:${decoded.data.pubkey}:${decoded.data.identifier}`;
        addUniqueTag(tags, seen, trimTrailingEmpty(['a', coord, relay]));
        addUniqueTag(tags, seen, ['p', decoded.data.pubkey]);
        break;
      }
      default:
        return fullMatch;
    }

    return prefix ? `nostr:${bech32}` : `nostr:${bech32}`;
  });

  return { content, tags };
}

/** Merges base tags (e.g. reply `e`/`p` tags) with extracted entity tags without duplicates. */
export function mergeNostrTags(baseTags: string[][], extraTags: string[][]): string[][] {
  const merged: string[][] = [];
  const seen = new Set<string>();
  for (const tag of [...baseTags, ...extraTags]) {
    addUniqueTag(merged, seen, tag);
  }
  return merged;
}
