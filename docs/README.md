# 维护资料目录

## 日常维护规范

- [词条数据与多视图架构](词条数据与多视图架构.md)：数据归属、共享视图、构建与架构保护。
- [简单事件与时间推定规范](简单事件与时间推定规范.md)：事件粒度、时间依据与推定精度。
- [来源标注规范](来源标注规范.md)：出处合并与适用范围。
- [国家与地区词条规范](国家与地区词条规范.md)：栏目、历史时期、引用及地图数据归属。
- [非凡生物页面规范](非凡生物页面规范.md)：物种、具名个体和材料的事实归属。

## 页面类型与写作入口

路径以 `source/` 为起点。选定页面类型后，复制对应写作模板，保留其中的字段说明。各类词条共同遵循[事实归属与多视图架构](词条数据与多视图架构.md)和[来源标注规范](来源标注规范.md)。

| 页面类型 | 写作模板 | 必要标记或路径 | 对应规范 |
| --- | --- | --- | --- |
| 人物档案 | [character.md](../scaffolds/character.md) | `characters/entries/人名.md`，`character_profile: true`；填写人物 ID、所属作品和有依据的图谱字段 | [人物建档与资料规则](../AGENTS.md#关系网与资料)、[人物来源](来源标注规范.md#人物页面) |
| 国家与地区 | [country.md](../scaffolds/country.md) | `worldview/countries/entries/名称.md`，路径选择国家详情 | [国家与地区规范](国家与地区词条规范.md) |
| 非凡物品 | [artifact.md](../scaffolds/artifact.md) | `artifacts/entries/` 下，填写 `catalog_groups` 并保留正式地址 | [物品来源与写法](来源标注规范.md#物品页面)、[栏目目录](词条数据与多视图架构.md#统一栏目目录与二三级导航已实现) |
| 非凡生物 | [creature.md](../scaffolds/creature.md) | `creatures/entries/物种名.md`，`creature_profile: true` | [非凡生物页面规范](非凡生物页面规范.md) |
| 组织与势力 | [organization.md](../scaffolds/organization.md) | `worldview/organizations/组织名/index.md` 使用**通用详情**；`organization_members` 对应人物档案中的组织名称，成员列表由构建生成 | [组织成员与来源](来源标注规范.md#组织页成员来源当前实现) |
| 途径 | [pathway.md](../scaffolds/pathway.md) | `worldview/pathways/途径名/途径名.md`，`pathway_page: true` | [途径单页阅读与来源汇总](词条数据与多视图架构.md#途径单页阅读与来源汇总) |
| 序列 | [sequence.md](../scaffolds/sequence.md) | 与所属途径同目录，`序列等级-名称.md`；填写 `sequence-level`、`sequence-name`、`pathway`。**序列汇入途径页**，链接指向对应序列锚点 | [途径与序列规范](词条数据与多视图架构.md#途径单页阅读与来源汇总) |
| 详细事件、简记 | [event.md](../scaffolds/event.md) | `timeline/故事内日期-事件名称.md`，`timeline_event: true`。新建时明确 `event_display`：`detail` 进入事件详情；**`brief` 简记进入时间轴**，以事件锚点定位。两者均填写事件 ID、原文顺序、概括与出处 | [简单事件与时间推定](简单事件与时间推定规范.md) |
| 普通世界观词条、关于、反馈说明 | 使用所在栏目的 Markdown 页面 | 世界观正式词条使用通用详情；`about/index.md`、`feedback/index.md` 等说明页使用通用文章布局 | [世界观词条写法](来源标注规范.md#世界观四类词条的共同写法)、[页面与路径](../AGENTS.md#页面路径和命名) |
| 栏目目录、力量体系总览 | 使用现有栏目入口 | `worldview/`、`characters/`、`artifacts/` 及其分类由共享目录生成；`power/index.md` 使用 `power_overview: true`，正文取自途径总览 | [栏目目录与导航](../AGENTS.md#栏目目录与导航) |
| 首页地图、关系网、时间轴、日历 | 使用现有视图入口 | 首页 `home: true`；关系网 `relationship_graph: true`；时间轴和日历分别使用 `timeline_view: main`、`timeline_view: calendar`。新增内容时编辑对应词条或主数据 | [词条数据与多视图架构](词条数据与多视图架构.md) |

`scaffolds/post.md` 是 Hexo 的通用文章脚手架。组织、序列、简记等有专用写作模板，即使最终复用其他页面展示，也应使用表中对应模板。

## 考据与待核事项

- [地图方位与疆界依据](maps/北大陆地形与国界推演.md)：现行国家接壤、古代势力推演及灾变时期。

- [人物资料分歧](Fandom人物档案比对.md)：已有档案中的争议身份、位阶与经历。
- [人物候选消歧](人物候选消歧记录.md)：建档候选的具名计数与同名称号。
- [国家资料线索](国家词条逐章核查.md)、[途径配方待核事项](来源标注规范.md#途径配方待核事项)。
- [物品待查线索](物品待查线索.md)：未立词条的对象与名称线索；已建物品的待核事项保留在正式词条。
- [故事线日期依据与待核线索](故事线日期考证.md)。

已核实的事实、出处和适用限制直接维护于正式词条。待查文档集中保留未解决的线索和原文定位。

## 配色依据

- [途径配色方案](途径配色方案.md)、[标识图像出处](途径官方彩色标识核对.md)与[原文考据](途径配色原文考据.md)。
- [组织与国家配色方案](组织与国家配色方案.html)。



## Git 收录范围

项目规范、持续更新的核对记录及重建地图所需的底图随仓库维护。新增长期文档时，在根目录 `.gitignore` 的 `docs` 清单中登记路径，并在本页加入入口。原文、缓存、临时扫描结果和旧图快照留在本地。

## 按需生成

- 候选链接表 `wiki-link-suggestions.tsv`：运行 `node tools/suggest-wiki-links.js` 按需生成；候选需人工审阅，不长期保存旧扫描结果。
- 本地阅读目录 `事件原文顺序.md`：运行 `node tools/build-timeline-file-index.js` 按需生成；在线目录由事件主数据直接生成，不保留过时本地清单。
