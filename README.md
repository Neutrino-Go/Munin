# Munin

[English](README.en.md) · [开发与维护指南](docs/README-AI.md)

Munin 是一个 Windows 学习工具。你可以把自己的资料按主题整理起来，用词卡和题目复习，也能在知识地图里找到相关内容。

<p align="center">
  <a href="https://github.com/Neutrino-Go/Munin/releases/download/v1.0.0/Munin-1.0.0-Windows-x64-Setup.exe"><img src="docs/media/download-windows.zh.png" width="413" alt="下载 Windows 安装程序：Munin 1.0.0，EXE，140 MB"></a>
  <a href="https://pan.baidu.com/s/1L6bm67jMs4boc-QaLVsVYA?pwd=LKT1"><img src="docs/media/download-baidu.zh.png" width="294" alt="百度网盘下载，提取码 LKT1"></a>
</p>
<p align="center"><sub>Windows x64 · <a href="https://github.com/Neutrino-Go/Munin/releases/download/v1.0.0/Munin-1.0.0-Windows-x64-Setup.exe.sha256">SHA-256 校验值</a> · <a href="https://github.com/Neutrino-Go/Munin/releases/tag/v1.0.0">发行页</a> · 百度网盘提取码 LKT1</sub></p>

## 介绍视频

<a href="docs/media/munin-intro.mp4"><img src="docs/media/intro-cover.zh.jpg" width="720" alt="Munin 介绍视频封面：你读过的东西，都去哪了？点击观看，时长 2 分 30 秒"></a>

2 分 30 秒看完：把资料放进来、长成知识星系、问问学习助手、出题与复习、看见进步。

![Munin 今日复习，显示示例主题和学习进度](docs/images/home.png)

## 下载和打开

**[Munin下载安装](https://github.com/Neutrino-Go/Munin/releases/download/v1.0.0/Munin-1.0.0-Windows-x64-Setup.exe)** · [SHA-256](https://github.com/Neutrino-Go/Munin/releases/download/v1.0.0/Munin-1.0.0-Windows-x64-Setup.exe.sha256) · [查看发行页](https://github.com/Neutrino-Go/Munin/releases/tag/v1.0.0)

适用于 Windows x64。安装界面跟随 Windows 深浅色设置，首次安装时可选择本地安装位置。已有学习资料可通过「设置 → 备份迁移」导入。

国内用户也可以从 [百度网盘](https://pan.baidu.com/s/1L6bm67jMs4boc-QaLVsVYA?pwd=LKT1)（提取码 LKT1）下载 `Munin-1.0.0-Windows-x64-Setup.exe`。

## 开始学习

1. 打开 **知识地图**，点 **＋**，先建一个主题。
2. 打开 **资料库 → 添加资料**，选文件和所属主题。看过预览后点 **确认更新索引**。想离线整理时，选择 **只更新本地索引，本次不发送AI**。
3. 在 **题库** 手动加题，或打开资料详情，选择 **从资料出题**。核对题目和答案后，在 **今日复习** 开始练习。在 **词条** 可以翻卡记词。

知识地图和题库左侧使用相同的目录层级。目录顶部的 **＋** 会按当前选中项提供新增操作，行尾的 **···** 用于编辑或删除对应条目。在知识地图中，拖动可旋转，滚轮可缩放，点击知识点可查看。

![Munin 知识地图，显示计算机与信息技术示例](docs/images/knowledge-map.png)

顶部搜索栏可以找资料、知识点、题目和视觉内容，输入后按 Enter 即可。题目详情集中显示题干、答案解析和关联资料，方便核对原文。新增词条时填写词条名称和释义，英文全称、中文全称可选填。

搜索词典里的缩写、全称或化学式时，Munin 也会查找相关插图旁的原文。点结果里的 **查看来源** 可定位到当前索引版本。资料库的 **更新索引** 会检查托管 Word，并分别显示文件变更和待核对的演示关联。

<details>
<summary>查看搜索结果、题目详情和词条编辑界面</summary>

![Munin 全局搜索结果，显示内容类型和命中词](docs/images/search.png)

![Munin 题目详情，显示题干、答案解析和原文片段](docs/images/question-detail.png)

![Munin 制作词条，显示中英文全称和释义](docs/images/term-editor.png)

</details>

## 在原文中手动整理 Word

打开已索引的 Word 资料，可上下滚动浏览全文。点击 **手动整理**，拖选要归类的原文，依次指定领域、学科、主题、分组和知识点。可以在归类窗口内新建下级条目。

按住 Shift 拖动可扩展连续选区，按住 Ctrl 拖动可追加不连续选区。同一段原文可归入多个路径，重叠时可选择这次要使用的上级。整理过程中可撤销或重做，未归类的段落仍可阅读。

点击 **完成整理** 后，可用 **上一章** 和 **下一章** 阅读，也可切回 **全文** 继续整理。手动归类保存在本地，知识点保留原文出处。

![Munin Word 手动整理，在全文中拖选原文并选择归类路径](docs/images/word-organizer.png)

<details>
<summary>查看整理后的章节阅读界面</summary>

![Munin 按章阅读已整理的 Word 原文，保留归类目录和原文标记](docs/images/word-chapters.png)

</details>

## 把问答变成自己的资料

打开侧栏的 **整理入库**，先选择资料根目录，再决定在哪里保存整理后的 Word：

- **编辑原文件**：直接修改你的 Word，写入前先备份。
- **由 Munin 托管**：建立独立副本，在副本中修改。页面会显示实际保存路径，也可以另选位置。

在 **问答落盘** 中提问，或从右上角打开学习助手，两处共用对话、历史和草稿。拖动助手左边缘可调整宽度。回答支持表格、代码和分段阅读；选中文字后，可复制或添加到下一轮对话。

AI 认为适合整理时，才会显示具体文档、章节和整理理由。勾选想做的操作，预览后再确认：补入 Word、补充术语、添加超链接、同步知识点或生成待审题目。需要新建 Word 时，勾选建议文稿后再从 10 套模板中选择。原文件后来有变化，可到 **差异审核** 核对后更新；托管副本与原件冲突时，由你决定采用哪边。

## 接入 AI 和换电脑

- **接入 AI**。在 **设置 → 模型连接** 选学习助手或图像助手，点 **新增API**。填服务商提供的地址、模型 ID 和密钥，保存后再点 **测试连接**。学习助手用来问答和出题，图像助手用来生成封面和图标。测试与实际调用可能由服务商计费。
- **换电脑**。在 **设置 → 备份迁移** 选择 **导出学习包**，设好密码。到新电脑用 **导入学习包** 打开，核对恢复范围后再确认。
- **统一备份**。在 **整理入库 → 统一备份** 选择完整迁移或日常增量。完整包可单独恢复；增量包需要对应的完整包及密码。托管 Word、学习记录、题库、图片、图标和可迁移的 API 密钥一起保存，外部原件按你的勾选纳入。

![Munin 模型连接，学习助手与图像助手分栏](docs/images/model-connections.png)
