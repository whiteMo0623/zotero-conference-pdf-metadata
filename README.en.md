# Zotero Conference PDF Metadata

[简体中文](README.md)

A Zotero 10 desktop plugin that supplements built-in PDF recognition in your personal library. It fills in conference metadata and follows explicit preprint links to published versions.

## Install and use

1. Download `zotero-conference-pdf-metadata.xpi` from the repository’s **Releases** or build it from source below.
2. In Zotero, open **Tools → Plugins**, click the gear, then choose **Install Plugin From File** and select the XPI.
3. Enable automatic PDF metadata retrieval in Zotero’s settings. Drop a PDF into the item list in your personal library as a standalone attachment.
4. After recognition finishes, inspect the PDF’s parent item. Conference matches fill in the venue and year. A linked published version supplies the item type, venue, and publication date. Zotero attaches the original PDF and records the preprint identifiers in Extra.

The manifest targets **Zotero 10.0.x**. The plugin uses Zotero’s internal document recognition API. Download the XPI from Releases for the first installation. Zotero’s plugin manager can check for later versions.

## How it matches

- The plugin handles newly imported, standalone PDFs stored in the personal library through automatic recognition. Linked files, group libraries, attachments with existing parents, and manual recognition are outside its scope.
- The plugin checks Crossref for available DOIs and repairs spaces after line-ending hyphens in title lookups. It checks PMLR’s official paper pages when the first page or Zotero item identifies a PMLR volume or paper URL. Other conference candidates come from Crossref and DBLP and must match the title and first author.
- When the first page says “Published as a conference paper at …”, the plugin also checks the first author's DBLP records for titles that differ only in spacing and case. If the venue and year agree with the header, it can restore missing spaces using the published title.
- The plugin recognizes AAAI conference papers deposited in Crossref as journal articles when the DOI and venue identify the official AAAI proceedings.
- The plugin follows Crossref preprint links and arXiv DOI version links in DataCite. A qualifying journal or conference record supplies the publication metadata. Extra records the preprint DOI and any original URL.
- Zotero's original result is retained when a lookup has no qualifying match, a DOI already identifies a journal article, or the plugin detects a conflict between conference editions.
- Built-in aliases cover common AI and computer science conferences including NeurIPS, ICLR, ICML, AAAI, CVPR, ICCV, ECCV, ACL, EMNLP, and KDD. Other conferences can match when the source supplies a suitable acronym.

## Data and privacy

The plugin may send a DOI or title to Crossref, a title and first author to DBLP, or an arXiv DOI to DataCite. PMLR requests load official volume listings or paper pages. The plugin compares PMLR titles and authors locally. Zotero’s built-in recognition may send extracted PDF data and the filename to Zotero’s recognition service. See the [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/), the [DBLP SPARQL service](https://blog.dblp.org/2024/09/09/introducing-our-public-sparql-query-service/), the [DataCite REST API](https://support.datacite.org/docs/rest-api), [PMLR](https://proceedings.mlr.press/), and [Zotero’s recognition code](https://github.com/zotero/zotero/blob/main/chrome/content/zotero/xpcom/recognizeDocument.js).

## Build from source

Run the following from the repository root with Python 3. The build uses the standard library. On Windows, use `py -3` in place of `python3`.

```sh
python3 scripts/build.py
```

The package is written to `dist/zotero-conference-pdf-metadata.xpi`. GitHub Actions checks the JavaScript syntax, manifest JSON, and XPI build. To publish a release, tag the commit with the version in `manifest.json` (for example, `v1.0.3`), attach the generated XPI to the corresponding GitHub Release, and register its version, download URL, SHA-256, and compatibility range in the [update manifest](updates.json).

Issues and pull requests are welcome. For recognition reports, include the Zotero and plugin versions, steps to reproduce, the expected and actual item type and conference fields, and a public DOI or paper link if available.

This project uses the [MIT License](LICENSE).
