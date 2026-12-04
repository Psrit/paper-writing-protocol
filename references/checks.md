# 三个检查脚本

使用 Node.js 20 或以上版本，无需额外依赖。脚本只读取稿件及配置，向标准输出写 JSON。退出码 0 表示未发现阻断项，1 表示有错误或文献未解决，2 表示输入或调用错误。review 提示需要人工处理，即使退出码为 0 也要读报告。保存报告到论文项目，不写入正文。正文 lint 以 UTF-8 Markdown 或纯文本为输入。TeX、Word 等格式先提取正文供 lint 检查，同时保留原文位置映射。不要将提取副本覆盖原稿。

## 文献核验

运行 node scripts/verify-references.mjs citations.json。可以加 --offline，仅比较已取得的来源记录。输入为对象数组，每项含唯一 id 与 metadata。metadata 使用 CSL JSON 字段，从 BibTeX、Zotero 或现有文献管理器导出并保留源键。arXiv ID 放在 arxiv 字段，year 或 issued 都可。脚本对 DOI 查询 Crossref，对无 DOI 的无版本 arXiv ID 查询该预印本的 DataCite 记录。特定 arXiv 版本、Crossref 未收录的 DOI 以及无标识符条目，应补充经人工核对的来源。仅向注册机构提交公开标识符。

示例结构中的实际字段值须以对应源为准。

    [
      {
        "id": "citekey",
        "metadata": {
          "type": "article-journal",
          "DOI": "10.0000/example",
          "title": "Example",
          "author": [{"family": "Example", "given": "A."}],
          "container-title": "Example Journal",
          "year": 2020,
          "volume": "1",
          "issue": "2",
          "page": "10–15"
        }
      }
    ]

人工记录可在同一项增加 evidence，包含 source（可定位的来源）及 record（按相同字段结构提取的来源元数据）。例如出版页 URL 与从该页读取的题名、作者、卷期等。不要把稿件条目复制成 evidence 当作核验。记录该来源的核查日期与范围。报告保留比较字段、差异和缺项。在线与印刷年份、姓名歧义及页码缩写等差异需人工复核。核查引用和论断的对应关系以及撤稿、更正和版本状态。对全文交付另核对正文引用键和参考文献列表。

## 术语与文风

运行 node scripts/lint-prose.mjs manuscript.md terms.json。terms.json 可省略。示例配置如下。

    {
      "terms": [{"preferred": "覆盖率", "aliases": ["涵盖度"]}],
      "prohibited": ["遥遥领先"]
    }

可识别的 Markdown 标题、表格、列表、引用块、代码围栏、图表标签和参考文献节会跳过。保护可识别的行内代码、引文、链接、比例、时间及数学式。破折号给出错误，冒号与疑似碎片句给出人工复核提示。逐条复核这些提示的语法功能。另检查被跳过的真实叙述性文字、未知术语、首次缩写展开、未命中的碎片句和语义衔接。脚本使用行号和列号定位，不改正文。

## 图位检查

运行 node scripts/check-figures.mjs figures.json manuscript.md。提交前加 --final。正文使用 [@fig:overview] 或 TeX 的图标签引用，例如 \ref{fig:overview}。引用多个图位时分别输入，或在检查用提取副本中逐一标记。统一 ID 到排版时再映射为最终图号。无插图时用空 figures 数组，并确认没有相应图引用。

    {
      "style": {
        "fonts": {"labels": "Inter", "math": "STIX"},
        "palette": "论文已选定色板和色值",
        "series": "系列与颜色、标记和线型对应关系",
        "colorSemantics": "颜色与语义对应关系",
        "lineWidth": 2,
        "markerSize": 6,
        "finalSize": "85 mm 宽",
        "formats": ["pdf", "png"]
      },
      "figures": [{
        "id": "overview",
        "kind": "schematic",
        "caption": "给出图注。",
        "purpose": "写明支持的论点。",
        "elements": "写明对象及关系。",
        "layout": "写明构图。",
        "labels": "写明图内标签、符号与单位。",
        "size": "写明尺寸、比例及字号。",
        "source": {"basis": "注明示意依据"},
        "status": "planned"
      }]
    }

kind 使用 data 或 schematic。status 使用 planned、review 或 complete。已完成插图填写 output 文件路径。数据图在 source 中写入 data 和 script 文件路径，并把其他复现参数保存在项目中。路径相对于 figures.json。草稿模式允许未生成的输出，缺字段、重复 ID 及引用没有对应记录仍会报告。交付模式要求配置齐全、文件存在及状态为 complete。人工检查真实输出的图注、字体、对比度、科学准确性和复现性。
