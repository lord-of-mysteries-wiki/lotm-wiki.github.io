#!/usr/bin/env python3
"""Locate mentions and co-occurrences in the supplied novels for manual review.

Usage: python3 tools/corpus_review.py NAME [OTHER_NAME] [--limit N]
Same-chapter mentions are search leads, not evidence of a relationship.
"""
import argparse
from functools import lru_cache
from io import StringIO
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BOOKS = (
    ('诡秘之主', ROOT / '诡秘之主-原文/《诡秘之主》精校版全本.txt', 'utf-8-sig'),
    ('宿命之环', ROOT / '宿命之环-原文/宿命之环++1到7部-第50章++暗藏的条件.txt', 'gb18030'),
)
COI_CONTINUATION = ROOT / '宿命之环-原文/宿命之环-第七部第五十一章至完结.txt'

def reference_texts():
    yield from BOOKS
    if COI_CONTINUATION.is_file():
        yield '宿命之环', COI_CONTINUATION, 'utf-8'

NUM = r'[一二三四五六七八九十百千万零〇0-9]+'
VOLUME = re.compile(r'^\s*(第' + NUM + r'[部卷]\s+[^\n\r]{1,50})\s*$')
SUMMARY = re.compile(r'^\s*第' + NUM + r'[部卷]总结\s*$')
CHAPTER = re.compile(r'^\s*\??(第' + NUM + r'章(?:\s*[^\n\r]{1,70})?)\s*$')
EXTRA = re.compile(r'^一个普通人的日常（' + NUM + r'）$')

def correct_coi_volume_seven_heading(text):
    # The collected edition labels chapter 37 with chapter 36's title.
    # The publisher's chapter 37 is 愚弄. Check the neighboring headings and
    # both openings before correcting the label, without changing either body.
    volume = re.search(r'^第七部 第二定律$', text, re.MULTILINE)
    if not volume:
        return text

    headings = []
    header = re.compile(r'^第' + NUM + r'([部卷章])[^\r\n]*$', re.MULTILINE)
    for match in header.finditer(text, volume.end()):
        if match.group(1) != '章':
            break
        headings.append(match)
    for first, second, following in zip(headings, headings[1:], headings[2:]):
        if (first.group() == second.group() == '第三十六章 往前走'
                and following.group() == '第三十八章 分配'
                and text[first.end():second.start()].lstrip().startswith('上下左右前后都是灰白雾气')
                and text[second.end():following.start()].lstrip().startswith('被无数知识灌输的“愚者”')):
            return text[:second.start()] + '第三十七章 愚弄' + text[second.end():]
    return text


@lru_cache(maxsize=1)
def read_reference_text(path, encoding):
    text = path.read_text(encoding=encoding)
    if path == BOOKS[1][1]:
        # This edition repeats an entire chapter, once with a damaged heading.
        # Only drop the first copy if the two bodies really are identical.
        repeated = list(re.finditer(r'(?m)^\??第五十八章 小风波”[ \t]*$', text))
        if len(repeated) == 2:
            first, second = repeated
            following = re.search(r'(?m)^第五十九章', text[second.end():])
            if following:
                end = second.end() + following.start()
                if text[first.end():second.start()].strip() == text[second.end():end].strip():
                    text = text[:first.start()] + text[second.start():]
        text = correct_coi_volume_seven_heading(text)
    return text


def iter_chapters(path, encoding):
    volume, heading, lines = '', '', []
    with (StringIO(read_reference_text(path, encoding)) if path == BOOKS[1][1]
          else path.open(encoding=encoding, errors='strict')) as source:
        for line in source:
            value = line.strip()
            vol = VOLUME.fullmatch(value)
            chapter = CHAPTER.fullmatch(value)
            extra = EXTRA.fullmatch(value)
            # The first book appends author notes and separately titled extras
            # after the final chapter. They are not part of that chapter.
            if value in ('完本感言（上）', '完本感言（下）', '番外', '（一个普通人的日常完）'):
                if heading and ''.join(lines).strip():
                    yield volume, heading, ''.join(lines)
                heading, lines = '', []
                if value == '番外':
                    volume = '番外'
                continue
            if extra or value == "番外 科尔杜村日常":
                if heading and ''.join(lines).strip():
                    yield volume, heading, ''.join(lines)
                volume, heading, lines = '番外', value, []
                continue
            # This edition names the final volume in the author's afterword,
            # immediately before its first chapter, without a separate heading.
            if path == BOOKS[0][1] and not heading and '第八部的名字很好猜，“愚者”' in value:
                volume = '第八部 愚者'
                continue
            if SUMMARY.fullmatch(value):
                if heading:
                    yield volume, heading, ''.join(lines)
                heading, lines = '', []
                volume = value + '之后（原文缺少卷名标题）'
                continue
            if vol or chapter:
                if heading:
                    yield volume, heading, ''.join(lines)
                    heading, lines = '', []
                if vol:
                    volume = vol.group(1)
                else:
                    heading = chapter.group(1)
            elif heading:
                lines.append(line)
    if heading and ''.join(lines).strip():
        yield volume, heading, ''.join(lines)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('name')
    parser.add_argument('other', nargs='?')
    parser.add_argument('--limit', type=int, default=20)
    parser.add_argument('--join-lines', action='store_true',
                        help='忽略正文中的排版空白后检索，保留原有卷章边界；匹配仅作核验线索')
    args = parser.parse_args()
    for book, path, encoding in reference_texts():
        matches = 0
        for volume, heading, body in iter_chapters(path, encoding):
            if args.join_lines:
                body = re.sub(r'\s+', '', body)
            if args.name not in body or (args.other and args.other not in body):
                continue
            matches += 1
            if matches > args.limit:
                continue
            print(f'{book} · {volume} · {heading}  ({body.count(args.name)} / {body.count(args.other) if args.other else "—"})')
            if args.other:
                # Print the nearest occurrence as a lead, with no assertion of relationship.
                best = None
                for match in re.finditer(re.escape(args.name), body):
                    pos = body.find(args.other, max(0, match.start()-160), match.end()+160)
                    if pos >= 0:
                        best = (min(match.start(), pos), max(match.end(), pos+len(args.other)))
                        break
                if best:
                    a,b = best
                    print('  ', re.sub(r'\s+', ' ', body[max(0,a-55):min(len(body),b+55)]))
        print(f'{book}: {matches} 章匹配；最多显示 {args.limit} 章')

if __name__ == '__main__':
    main()
