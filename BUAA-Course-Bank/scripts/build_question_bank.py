#!/usr/bin/env python3
"""Build GitHub Pages question banks from the course sources in this repository."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import quote, urlsplit
from xml.etree import ElementTree
from zipfile import ZipFile


def text(value):
    return re.sub(r'\s+', ' ', value.strip())


def joined(value):
    compact = re.sub(r'(?<=[\u3400-\u9fff])\s*\n\s*(?=[\u3400-\u9fff])', '', value.strip())
    return text(compact)


def record(number, section, kind, question, options, answer, **extra):
    return dict(number=int(number), section=section, kind=kind, question=question,
                options=options, answer=answer, **extra)


def modernization(source):
    raw = subprocess.run(['pdftotext', '-layout', str(source), '-'], check=True,
                         capture_output=True, encoding='utf-8').stdout
    raw = re.sub(r'^北航 2026 秋季.*?第\s*\d+\s*页\s*$', '', raw, flags=re.M).replace('\f', '\n')
    sections = re.split(r'^(第[一二三四五六七八九十]+讲|结语)[ \t]*$', raw, flags=re.M)
    for section, block in zip(sections[1::2], sections[2::2]):
        parts = re.split(r'^[ \t]*(\d+)\.\s*(单选题|多选题|判断题)\s+', block, flags=re.M)
        for number, kind, item in zip(parts[1::3], parts[2::3], parts[3::3]):
            stem, tail = re.split(r'答案[：:]', item, maxsplit=1)
            answer, note = re.split(r'简析[：:]', tail, maxsplit=1)
            fields = re.split(r'^[ \t]*([A-H])[.．、][ \t]+', stem, flags=re.M)
            yield record(number, section, kind, joined(fields[0]),
                         dict(zip(fields[1::2], map(joined, fields[2::2]))), joined(answer), note=joined(note))


def engineering_ethics(source):
    rows = json.loads(source.read_text(encoding='utf-8'))['questions']
    for row in rows:
        answer = str(row['answer'])
        kind = '判断题' if answer.lower() in ('true','false') else ('多选题' if len(answer)>1 else '单选题')
        yield record(row['id'], f"第 {row['lecture']} 讲 · {row['lectureTitle']}", kind,
                     row['question'], row['options'],
                     {'true':'正确', 'false':'错误'}.get(answer, answer),
                     aliases=[alias for alias in row.get('questionAliases',[]) if alias != row['question']],
                     answerText=row.get('answerText') if kind!='判断题' else None)


def ai_ethics(source):
    word = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    with ZipFile(source) as doc:
        root = ElementTree.fromstring(doc.read('word/document.xml'))
    section = None
    for paragraph in root.iter(word+'p'):
        line = ''.join(node.text or '' for node in paragraph.iter(word+'t'))
        if line.startswith('第'):
            section = line.strip()
        match = re.match(r'^(\d+)\.\s*(.+)$', line)
        if match:
            if not section:
                raise ValueError('答案条目前缺少章节标题')
            number, answer = match.groups()
            yield dict(number=int(number), section=section, kind='答案条目', answer=answer)


def image_link(label):
    match = re.fullmatch(r'!?\[[^\]]*\]\((https://[^\s)]+)\)', label)
    if not match:
        return None
    url = match[1]
    if urlsplit(url).hostname != 'rain-oplat.xuetangx.com':
        raise ValueError(f'不支持的图源 {url}')
    return url


def markdown(source):
    raw = source.read_text(encoding='utf-8')
    headers = list(re.finditer(r'^###\s+(.+?)（(\d+)\s*题）[ \t]*$', raw, re.M))
    pattern = re.compile(
        r'^\*\*(\d+)（(单选|多选|判断)(，图示)?）\*\* ([^\n]+)\n(.*?)^\*\*正确答案：([^*]+)\*\*[ \t]*$',
        re.M | re.S,
    )
    if not headers:
        raise ValueError('找不到题库章节，请使用「### 章节名（N 题）」格式')
    for idx, header in enumerate(headers):
        name, count = header.groups()
        end = headers[idx+1].start() if idx+1 < len(headers) else len(raw)
        matches = list(pattern.finditer(raw, header.end(), end))
        if len(matches) != int(count):
            raise ValueError(f'{source.name} {name} 标记为 {count} 题，读取到 {len(matches)} 题')
        for match in matches:
            number, kind, figure, stem, options_text, answer = match.groups()
            fields = re.split(r'(?:^|[\u3000\n])([A-H])\.\s*', options_text.strip())
            if fields[0].strip():
                raise ValueError(f'{name} {number} 选项格式有误')
            options = dict(zip(fields[1::2], map(str.strip, fields[2::2])))
            item = record(number, name, kind+'题', stem.strip(), options, answer)
            if figure:
                images = {key: image_link(label) for key, label in options.items()}
                if not images or not all(images.values()):
                    raise ValueError(f'{name} {number} 图示题缺少选项图源')
                if source.name == '马克思主义与当代科技-题库.md' and '马德保半球' in stem:
                    images = {key: f'./img/marx-tech/magdeburg-{key.lower()}.webp' for key in images}
                item.update(options=dict.fromkeys(options,'图示'), optionImages=images)
            yield item


COURSES = [
    ('modern','中国式现代化','中国式现代化/中国式现代化题库.pdf','题干、选项、答案及简析',modernization),
    ('ethics','工程伦理','工程伦理（网课）/工程伦理_官方答案题库.txt','题干、选项及答案',engineering_ethics),
    ('ai','人工智能安全与伦理','人工智能安全与伦理（网课）/人工智能安全与伦理_答案速查版.docx',
     '按章节与题号索引的答案速查资料',ai_ethics),
    ('marx-tech','马克思主义与当代科技','马克思主义与当代科技/马克思主义与当代科技-题库.md',
     '2026 秋季 · 14 份作业，含题干、选项和答案',markdown),
]


def validate(item, output):
    if not item['section'] or item['number'] < 1 or not item['answer']:
        raise ValueError(f"缺少章节、题号或答案 {item['id']}")
    kind = item['kind']
    answer = item['answer']
    if kind == '答案条目':
        return
    if not item['question']:
        raise ValueError(f"题干为空 {item['id']}")
    if kind == '判断题':
        if answer not in ('正确','错误','√','×','对','错'):
            raise ValueError(f"判断题答案非法 {item['id']} {answer}")
    elif not re.fullmatch(r'[A-H]+', answer) or not set(answer).issubset(item['options']) or (
        kind == '单选题' and len(answer) != 1
    ) or (kind == '多选题' and len(set(answer)) < 2):
        raise ValueError(f"题目选项和答案不一致 {item['id']} {answer}")
    for path in item.get('optionImages', {}).values():
        if path.startswith('./') and not (output/path).is_file():
            raise ValueError(f'缺少本地图示 {path}')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=Path.cwd())
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    root = args.root.resolve()
    output = (args.output or root/'docs').resolve()
    legacy = json.loads(Path(__file__).with_name('course-identities.json').read_text(encoding='utf-8'))
    selected = list(COURSES)
    registered = {Path(path) for _,_,path,_,_ in selected}
    for path in sorted(root.glob('*/*-题库.md')):
        relative = path.relative_to(root)
        if relative in registered or relative.parts[0].startswith('.') or relative.parts[0] in ('docs','scripts'):
            continue
        name = path.stem.removesuffix('-题库')
        course_id = 'course-' + hashlib.sha256(name.encode()).hexdigest()[:12]
        selected.append((course_id,name,str(relative),'题干、选项及答案',markdown))
    banks = []
    ids = set()
    repo = 'https://github.com/Mars-yang0/BUAA-OnlineCourses_Answers/blob/main/'
    for course_id, name, path, description, read in selected:
        items = list(read(root/path))
        if not items:
            raise ValueError(f'题库为空 {path}')
        for item in items:
            key = f"{item['section']}|{item['number']}"
            digest = hashlib.sha256(key.encode()).hexdigest()[:16]
            item['id'] = legacy.get(course_id,{}).get(key,f'{course_id}-{digest}')
            if item['id'] in ids:
                raise ValueError(f'题号重复 {name} {key}')
            validate(item, output)
            ids.add(item['id'])
        banks.append(dict(id=course_id,name=name,source=repo+quote(path),
                          file=Path(path).name,description=description,items=items))
        print(f'{name} {len(items)}')
    if len({bank['id'] for bank in banks}) != len(banks):
        raise ValueError('课程名称重复')
    data = output/'data'
    data.mkdir(parents=True,exist_ok=True)
    for bank in banks:
        course_id = json.dumps(bank['id'])
        payload = json.dumps(bank,ensure_ascii=False,separators=(',',':'))
        (data/(bank['id']+'.js')).write_text(f'window.questionBanks[{course_id}] = {payload};\n',encoding='utf-8')
    (data/'catalog.js').write_text('window.courseCatalog = '+json.dumps([b['id'] for b in banks])+';\n',encoding='utf-8')


if __name__ == '__main__':
    main()
