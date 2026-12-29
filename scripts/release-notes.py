"""Build the team Word attachment from this release's Markdown notes."""
import json
import re
import sys
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


def build(tag, destination):
    version = 'v' + json.loads(Path('package.json').read_text(encoding='utf-8'))['version']
    if tag != version or not re.fullmatch(r'v\d+\.\d+\.\d+', tag):
        raise ValueError('The release tag must match the app version.')
    lines = Path('RELEASE_NOTES.md').read_text(encoding='utf-8').splitlines()
    title = f'Online LMS {tag} release notes'
    if not lines or lines[0] != '# ' + title or not any(line.strip() for line in lines[1:]):
        raise ValueError('Check the release notes title, version and content.')

    doc = Document()
    doc.core_properties.title = title
    doc.core_properties.author = 'LMS'
    doc.core_properties.version = tag[1:]
    section = doc.sections[0]
    section.page_width, section.page_height = Inches(8.5), Inches(11)
    section.left_margin = section.right_margin = Inches(1)
    section.top_margin = section.bottom_margin = Inches(1)
    for name, size in [('Normal', 12), ('Title', 18), ('Heading 1', 15),
                       ('Heading 2', 13), ('List Bullet', 12)]:
        style = doc.styles[name]
        style.font.name = 'Times New Roman'
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor.from_string('000000')
        heading = name not in ('Normal', 'List Bullet')
        style.font.bold = heading
        for fonts in style.element.xpath('./w:rPr/w:rFonts'):
            for key in list(fonts.attrib):
                if 'theme' in key.lower():
                    del fonts.attrib[key]
        for border in style.element.xpath('./w:pPr/w:pBdr/w:bottom'):
            border.set(qn('w:val'), 'nil')
        fmt = style.paragraph_format
        fmt.line_spacing = 1.1
        fmt.space_before = Pt(10 if name.startswith('Heading') else 0)
        fmt.space_after = Pt(6)
        fmt.keep_with_next = heading

    doc.add_heading(title, 0)
    prefixes = {'## ': 'Heading 1', '### ': 'Heading 2', '- ': 'List Bullet'}
    for line in lines[1:]:
        if not line.strip():
            continue
        style = 'Normal'
        for prefix, name in prefixes.items():
            if line.startswith(prefix):
                style, line = name, line[len(prefix):]
                break
        paragraph = doc.add_paragraph(style=style)
        for i, part in enumerate(line.split('**')):
            run = paragraph.add_run(part)
            if i % 2:
                run.bold = True
    destination.mkdir(parents=True, exist_ok=True)
    output = destination / f'Online-LMS-{tag}-Release-Notes.docx'
    doc.save(output)
    if [p.text for p in Document(output).paragraphs] != [p.text for p in doc.paragraphs]:
        raise ValueError('Word verification failed.')
    print(output)


if __name__ == '__main__':
    build(sys.argv[1], Path(sys.argv[2]))
