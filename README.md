# Zotero 会议论文自动识别

[English](README.en.md)

给 Zotero 10 桌面版使用的插件。把论文 PDF 导入个人文库时，它会在 Zotero 自带的识别流程中补充会议论文元数据，并沿预印本的明确版本关联查找正式出版记录。

## 安装与使用

1. 在仓库的 **Releases** 下载 `zotero-conference-pdf-metadata.xpi`，或按下文从源码构建。
2. 打开 Zotero 的 **工具 → 插件**，点击齿轮，选择 **从文件安装插件**，选中下载的 `.xpi`。
3. 在 Zotero 设置中启用自动检索 PDF 元数据，再将 PDF 拖入个人文库的条目列表。请将文件添加为独立附件，以触发自动识别。
4. 识别完成后查看 PDF 的父条目。会议论文显示核实的会议名称和年份。从预印本找到正式出版记录时，父条目使用正式记录的类型、出版物和日期，原 PDF 仍作为附件，预印本标识记录在「其他」字段。

插件声明兼容 **Zotero 10.0.x**，并依赖 Zotero 内部的文件识别接口。首次安装请从 Releases 下载 XPI，后续版本可由 Zotero 的插件管理器检查更新。

## 匹配范围

- 插件处理自动识别流程中个人文库里的新导入、由 Zotero 保存的顶层 PDF。链接文件、群组文库、已有父条目的附件和手动发起的识别都在处理范围之外。
- 插件用可用的 DOI 查询 Crossref，并在标题查询时修复换行留下的连字符空格。PDF 首页或 Zotero 记录提供 PMLR 卷号或论文链接时，插件会核对 PMLR 官方论文页。其他会议候选来自 Crossref 和 DBLP，按标题和第一作者匹配。
- PDF 首页明确写有 “Published as a conference paper at …” 时，插件还会在第一作者的 DBLP 记录中忽略题名空格进行核对。会议和年份与页眉一致时，可用正式题名修复粘连的单词。
- 当 DOI 和出版物名称均指向 AAAI 官方会议论文集时，即使 Crossref 将其登记为期刊文章，插件也按会议论文识别。
- 预印本通过 Crossref 的正式出版关联或 DataCite 中的 arXiv DOI 版本关联查询正式记录。获取有效的期刊或会议记录后，插件以该记录填写元数据，并记录预印本 DOI 及已有的网址。
- 缺少可靠匹配、DOI 已指向期刊版本或识别到会议版本冲突时，插件沿用 Zotero 原识别结果。
- 内置常见 AI 和计算机科学会议的别名，例如 NeurIPS、ICLR、ICML、AAAI、CVPR、ICCV、ECCV、ACL、EMNLP 和 KDD。数据库提供合适的会议简称时，也可匹配其他会议。

## 数据与隐私

插件可能向 Crossref 查询 DOI 或标题，向 DBLP 查询标题和已有的第一作者，向 DataCite 查询 arXiv DOI，并访问 PMLR 官方卷目录或论文页。PMLR 的标题和作者匹配在本地完成。Zotero 自带的识别流程可能向 Zotero 的识别服务发送提取的 PDF 数据和文件名。相关服务见 [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)、[DBLP SPARQL 服务](https://blog.dblp.org/2024/09/09/introducing-our-public-sparql-query-service/)、[DataCite REST API](https://support.datacite.org/docs/rest-api)、[PMLR](https://proceedings.mlr.press/) 和 [Zotero 识别实现](https://github.com/zotero/zotero/blob/main/chrome/content/zotero/xpcom/recognizeDocument.js)。

## 从源码构建

在仓库根目录用 Python 3 构建，脚本只使用标准库。Windows 上可用 `py -3` 替代 `python3`。

```sh
python3 scripts/build.py
```

安装包生成在 `dist/zotero-conference-pdf-metadata.xpi`。GitHub Actions 会检查脚本语法、清单 JSON 和 XPI 打包。维护者发布版本时，使用与 `manifest.json` 版本号一致的标签（如 `v1.0.3`），将生成的 XPI 附到对应的 GitHub Release，并在 [更新清单](updates.json) 中登记版本、下载地址、SHA-256 和兼容范围。

欢迎提交 Issue 或 PR。反馈识别问题时，请提供 Zotero 与插件版本、复现步骤、预期与实际的条目类型和会议字段，以及可公开的 DOI 或论文链接（如有）。

本项目采用 [MIT 许可证](LICENSE)。
