# Munin

[简体中文](README.md) · [Developer and AI guide](docs/README-AI.md)

Munin is a Windows study app. Organize your own study materials, review with flashcards and questions, and explore related ideas on a knowledge map.

<p align="center">
  <a href="https://github.com/Neutrino-Go/Munin/releases/download/v1.0.0/Munin-1.0.0-Windows-x64-Setup.exe"><img src="docs/media/download-windows.en.png" width="431" alt="Download Munin 1.0.0 for Windows (EXE installer, 140 MB)"></a>
</p>
<p align="center"><sub>Windows x64 · <a href="https://github.com/Neutrino-Go/Munin/releases/download/v1.0.0/Munin-1.0.0-Windows-x64-Setup.exe.sha256">SHA-256 checksum</a> · <a href="https://github.com/Neutrino-Go/Munin/releases/tag/v1.0.0">Release page</a> · Mainland China mirror: <a href="https://pan.baidu.com/s/1L6bm67jMs4boc-QaLVsVYA?pwd=LKT1">Baidu Netdisk</a> (code LKT1)</sub></p>

## Intro video

<a href="docs/media/munin-intro.mp4"><img src="docs/media/intro-cover.en.jpg" width="720" alt="Munin intro video cover. Select to watch (2 min 30 s)"></a>

A 2½-minute tour: adding your materials, the knowledge galaxy, asking the study assistant, questions and review, and your progress. The video is in Chinese.

![Munin's daily review page with sample topics and progress](docs/images/home.png)

## Download and open

**[Munin下载安装](https://github.com/Neutrino-Go/Munin/releases/download/v1.0.0/Munin-1.0.0-Windows-x64-Setup.exe)** · [SHA-256](https://github.com/Neutrino-Go/Munin/releases/download/v1.0.0/Munin-1.0.0-Windows-x64-Setup.exe.sha256) · [Release page](https://github.com/Neutrino-Go/Munin/releases/tag/v1.0.0)

For Windows x64. The installer follows the Windows light or dark setting and lets you choose a local folder on first install. Use Settings → Backup and Migration to import existing study data.

## Start studying

1. Open **知识地图** (Knowledge Map) and use **＋** to create a topic.
2. Go to **资料库 → 添加资料** (Library → Add Materials). Choose your files and their topics. Check the preview and confirm. Select **只更新本地索引，本次不发送AI** to index the files locally without sending their content to an AI provider.
3. Add your own questions in **题库** (Question Bank), or open a file's details and choose **从资料出题** (Generate Questions). Check the questions and answers before starting a session in **今日复习** (Daily Review). Open **词条** (Terms) to practice with flashcards.

The Knowledge Map and Question Bank share the same directory structure. The **＋** menu shows what you can add under the current selection, and a row's **···** menu contains actions for that entry. Drag the knowledge map to rotate it, use the wheel to zoom, and click a knowledge point to see its details.

![Munin's knowledge map with sample computer and information technology topics](docs/images/knowledge-map.png)

Type in the search bar and press Enter to search materials, knowledge points, questions, or visual content. Open a question to review its prompt, answer, explanation, and linked sources together. When creating a term, enter its name and definition. The full English and Chinese names are optional.

When you search for an abbreviation, full name, or chemical formula found in the glossary, Munin also checks the text near related figures. Select **查看来源** (View Source) to open the current indexed version. **更新索引** (Update Index) in the library checks managed Word documents and shows file changes and demo links that need review separately.

<details>
<summary>See the search, question details, and term editor</summary>

![Munin global search results with content types and highlighted matches](docs/images/search.png)

![Munin question detail with the prompt, answer, explanation, and source excerpt](docs/images/question-detail.png)

![Munin term editor with optional full English and Chinese names](docs/images/term-editor.png)

</details>

## Organize a Word document by hand

Open an indexed Word document to scroll through the full text. Select **手动整理** (Organize Manually), then drag to select a passage. Assign it to a domain, then refine the selection into a subject, topic, group, and knowledge point. You can create entries as you go.

Hold Shift while dragging to extend a continuous selection, or hold Ctrl to add a separate passage. One passage can belong to several paths. When selections overlap, choose the parent path to use. Undo and redo are available while organizing, and unclassified passages remain readable.

Select **完成整理** (Finish Organizing) to read chapter by chapter. You can switch to **全文** (Full Text) and continue organizing. Changes are saved locally, and knowledge points retain links to their source passages.

![Munin's Word organizer with a text selection and its classification options](docs/images/word-organizer.png)

<details>
<summary>See the chapter reader after organizing</summary>

![Munin's chapter reader with the classification tree and source annotations](docs/images/word-chapters.png)

</details>

## Turn a conversation into study notes

Open **整理入库** (Organize and Save) in the sidebar. Choose a source folder, then decide how Munin should edit Word documents:

- **编辑原文件** (Edit Originals): edit your own Word files, with a backup before writing.
- **由 Munin 托管** (Keep a Separate Copy): create and edit copies in a separate folder. Munin shows the actual location, which you can change.

The **问答落盘** (Chat and Save) page and the top-right study assistant share conversations, history, and drafts. Drag the assistant's left edge to resize it. Answers support headings, tables, code, and text diagrams. Select text to copy it or add it to your next question.

When the AI proposes useful additions, Munin shows the document, section, and reason. Select what to do, review the preview, and confirm: update Word, add terms or links, save knowledge points, or draft questions for review. For a new document, select the proposed document first, then choose from 10 Word templates. If the original changes later, use **差异审核** (Review Changes) to check it. You decide which version to keep when changes conflict.

## Connect AI or move to another computer

- **Connect AI.** Open **设置 → 模型连接** (Settings → Model Connections). Choose the study or image assistant and select **新增API** (Add API). Enter the service URL, model ID, and key from your provider. Save and test the connection. The study assistant answers questions and drafts quizzes. The image assistant creates covers and icons. Your provider may charge for tests and AI requests.
- **Move your library.** Open **设置 → 备份迁移** (Settings → Backup and Migration), export a learning package, and set a password. Import it on the new computer and review what will be restored before confirming.
- **Back up everything together.** Open **整理入库 → 统一备份** (Organize and Save → Unified Backup). A full package can be restored on its own; an incremental package also needs its matching full package and password. Backups include managed Word copies, study records, questions, images, icons, and transferable API keys. Choose whether to include linked originals.

![Munin's separate connections for the study assistant and the image assistant](docs/images/model-connections.png)
