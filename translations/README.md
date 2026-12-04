# 英文翻译

`en/` 保存英文编辑稿。每份稿件用 `translation_of` 指向正式条目的 `entry_id`。没有实体 ID 的现有页面暂按相对于 `source/` 的文档路径定位。路径仅供草稿配对，正式英文路由仍按多语言实施规范生成。

草稿维护英文标题、正文、可选检索别名 `aliases`，以及已有事件摘要 `event_summary` 和日历短名 `event_calendar_label` 的译文。事实、日期、关系与卷章仍以中文主资料为准。草稿中的相对站内链接以中文主资料的正式页面位置为基准，渲染时由读取层将目标解析为对应语言的正式路径和章节锚点。栏目中由共享模板生成的正文和列表按语言生成，栏目草稿只包含原页面独立维护的文字。

译稿中的卷号和卷内章号沿用中文主资料。WebNovel 的全书章号及卷名另记在译名依据中。封印物编号沿用主资料，译名表保留英文名称及可确证的检索别名。

`terms.en.json` 按中文主资料标识保存共用英文名称和检索别名。已有术语的正文草稿直接取该名称，省略 `title`。当前收录 22 条常规途径、10 条外神途径及其 320 个序列，以及已译的纪元、地理与组织词条名称。途径沿用本站按起始序列命名的习惯，序列 0 对应的常见途径名称作为别名。序列名称如有版本差异，保留与本站正式标题相符的用法，例如守知者用 **Knowledge Keeper**，别名 **Detective**。

完整的途径译稿由翻译检查调用共享途径读取器，对照总览与序列各节，并带入原有出处与适用范围。22 条常规途径和 10 条外神途径均已通过这项核对。序列别名和古称沿用中文来源编号，站内链接和其他内联出处还需核对对应锚点。

`source_revision` 是审阅译文时所对应中文文件的 SHA-256。运行 `node tools/check-translations.js` 检查配对，并报告主资料已变更的译文。审阅后可用 `shasum -a 256` 计算对应中文文件的校验值。加 `--missing` 可查看尚无稿件的源文档。验收全量稿件时运行 `node tools/check-translations.js --complete`，有缺稿或源版本已变更时检查失败。该清单覆盖 Markdown 主资料，包括汇入共享页面的源文档。分类目录等生成页由渲染层检查。

角色目录的作品归属、分类、数量和排序由中文档案和共享统计生成。克莱恩英文详情复用晋升、来源与关系数据；中文档案发生改动时，复核英文稿的正文、段落与出处对应后再更新版本。

`relations.en.json` 按原关系 ID 维护英文名称和代表摘要。其 `source_revision` 由 `relationTranslationRevision` 根据关系双方、分类、标签、方向及当前人物的名称与摘要投影计算。构建检查相关译文是否仍匹配，日期和出处在构建时读取共享关系资料。复核后再刷新对应版本。

英文导航的短标签与栏目全称由同一导航配置提供。页面标题、悬停提示和无障碍标签保留完整含义。修改后检查英文档案、角色目录和窄屏导航。

## 并行翻译与复核

1. 从 `node tools/check-translations.js --missing` 的结果派发词条，按同一组人物、事件或术语分批。每个源条目只分给一人。译者只编辑自己负责的英文稿，共享译名表和译稿检查由整合者维护。
2. 先查共用译名，再核对正版及已有英语用法。现实人名、神话名、宗教职衔和职业名称优先采用与原义吻合的既有写法。作品专名保留可核实的拼写、重音和姓名次序。版本异写和拟改用名记录出处，由整合者核实后决定是否收为检索别名。
3. 英文按百科文风重新组织句子，保留原文的事实、时序、来源范围和必要限定。复用中文主资料的稳定标识、日期、关系与封印物编号。事件翻译已有的摘要和日历短名，人物稿沿用正文相应章节与链接。
4. 合并时复核同一名称在跨页引用中的写法，并检查译稿配对、源文件版本、卷章、链接和锚点。统计已经有稿、缺稿及主资料已变更的篇数。生成的英文目录、搜索、关系网、时间线和日历在接入对应读取层后验证。

## 译名依据

常见英文文化用语、作品专名和需要复核的译名见[英文译名对照表](英文译名对照表.md)。正式译名和检索别名以 `terms.en.json` 为准。

| 中文名 | 英文用法 | 依据 |
| --- | --- | --- |
| 诡秘之主（书名） | *Lord of Mysteries* | [WebNovel 正版英文版](https://www.webnovel.com/book/11022733006234505)、[Yen Press 书系](https://yenpress.com/series/lord-of-mysteries) |
| 宿命之环（书名） | *Circle of Inevitability* | [WebNovel 正版英文版](https://www.webnovel.com/book/25759730405792805) |
| 克莱恩·莫雷蒂、周明瑞 | Klein Moretti, Zhou Mingrui | [WebNovel 正版英文版简介](https://www.webnovel.com/book/11022733006234505) |
| 格尔曼·斯帕罗、鲁恩王国 | Gehrman Sparrow, Loen Kingdom | [WebNovel 第 1132 章](https://www.webnovel.com/ms/book/11022733006234505/43939936541395679) |
| 道恩·唐泰斯、夏洛克·莫里亚蒂、梅林·赫尔墨斯、源堡 | Dwayne Dantès, Sherlock Moriarty, Merlin Hermes, Sefirah Castle | [WebNovel 第 1373 章](https://www.webnovel.com/book/11022733006234505/46571612270551054) |
| 诡法师、古代学者、奇迹师、诡秘侍者 | Bizarro Sorcerer, Scholar of Yore, Miracle Invoker, Attendant of Mysteries | [WebNovel 章节目录](https://www.webnovel.com/book/11022733006234505/catalog) |
| 秘偶大师 | Marionettist，检索别名 Nimblewright Master | [英文百科序列术语用法](https://lordofmysteries.wiki.gg/wiki/Pathways/List_of_Sequence_Names)、[旧译读者用法](https://www.reddit.com/r/LordofTheMysteries/comments/1dw9uxu) |
| 命运木马 | Trojan Horse of Destiny，检索别名 Fate Stealer | [英文百科序列名称与别名](https://lordofmysteries.wiki.gg/wiki/Error_Pathway/Abilities) |
| 航海家、灾难主祭 | Seafarer, Cataclysmic Interrer | [诡秘世界官方英文研究手册](https://www.lomworld.com/handbook/en?categoryId=62&overviewId=37&sequenceId=235) |
| 萨斯利尔 | Sasrir | [WebNovel 第 668 章](https://www.webnovel.com/book/11022733006234505/40287346851108940) |
| 瑞尔·比伯、凯蒂·斯蒂芬娜·比伯 | Ray Bieber, Katy Stefania Bieber | [《诡秘之主》第 46 章英文正文](https://novelori.com/en/novels/lord-of-the-mysteries/chapters/46/) |
| 龙泽尔、尤里斯安 | Frunziar Edward, Ulyssan | [WebNovel 第 699 章](https://www.webnovel.com/de/book/11022733006234505/40560261152694099) |
| 德维尔爵士、托勒、海莉叶·沃克、卡伦（德维尔的管家） | Sir Deweyville, Tolle, Hayley Walker, Cullen | [WebNovel 第 89 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/a-simple-mission_32019577755984257)、[第 91 章英文正文](https://novelori.com/en/novels/lord-of-the-mysteries/chapters/91/) |
| 弗莱、劳维斯太太 | Frye, Mrs. Lauwis | [WebNovel 第 120 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/workhouse_32998247777762687) |
| 昆汀·科恩 | Quentin Cohen | [WebNovel 第 24 章](https://www.webnovel.com/ms/book/11022733006234505/31326209778445392) |
| 梅高欧丝、兰尔乌斯、克里斯蒂娜 | Megose, Lanevus, Christina | [WebNovel 第 116 章](https://www.webnovel.com/ms/book/11022733006234505/32998037072705985) |
| 安丽萨、路易斯·维恩 | Aulisa, Lewis Wien | [WebNovel 第 396 章](https://www.webnovel.com/book/11022733006234505/37839980248235192)、[第 680 章](https://www.webnovel.com/book/11022733006234505/40378247149569873) |
| 海纳斯·凡森特、西里斯·阿瑞匹斯 | Hanass Vincent, Sirius Arapis | [WebNovel 第 103 章](https://www.webnovel.com/book/11022733006234505/32997835477678469) |
| 因斯·赞格威尔、拉里昂 | Ince Zangwill, Larrion | [WebNovel 第 19 章](https://www.webnovel.com/ms/book/11022733006234505/31208778930126601)、[第 1289 章](https://www.webnovel.com/book/11022733006234505/45129713886230191) |
| 博诺瓦·古斯塔夫、夏尔 | Bornova Gustav, Ciel | [WebNovel 第 1275 章](https://www.webnovel.com/book/11022733006234505/45054094024438160)、[第 264 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/a-five-person-gathering_36292124517387967) |
| 梅桑耶斯、卢卡·布鲁斯特 | Maysanchez, Lucca Brewster | [WebNovel 第 965 章](https://www.webnovel.com/id/book/11022733006234505/42575071918741204)、[第 1381 章](https://www.webnovel.com/book/11022733006234505/47290670846629337) |
| 威尔·昂赛汀、艾伦·克瑞斯、维尔玛·葛莱蒂斯 | Will Auceptin, Aaron Ceres, Wilma Gladys；威尔重启后使用 Will Ceres | [WebNovel 第 770 章](https://www.webnovel.com/ms/book/11022733006234505/41092195788310634)、[第 818 章](https://www.webnovel.com/pt/book/11022733006234505/41501967880612046)、[第 937 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/several-days-later_42348962274922781) |
| 维克罗尔、艾略特·维克罗尔、刻利 | Vickroy, Elliott Vickroy, Klee | [WebNovel 第 42 章](https://www.webnovel.com/book/11022733006234505/31486397009422267)、[第 44 章英文正文](https://beyonder.pages.dev/read/lotm/webnovel/44/) |
| 罗森·达克威德、谢尔敏 | Lawson Darkweed, Scharmaine；检索别名 Rosen Darkweed, Shermin | [《诡秘之主》第 83 章英文正文](https://beyonder.pages.dev/read/lotm/webnovel/83/)、[第 95 章英文正文](https://beyonder.pages.dev/read/lotm/webnovel/95/) |
| 古拉因、乌利卡、尼拜斯 | Kolain City, Ulika, Nibbs | [《诡秘之主》第 907 章英文正文](https://beyonder.pages.dev/read/lotm/webnovel/907/)、[第 970 章英文正文](https://beyonder.pages.dev/read/lotm/webnovel/970/) |
| 多里安·格雷·亚伯拉罕 | Dorian Gray Abraham | [WebNovel 第 1207 章](https://www.webnovel.com/book/11022733006234505/44619372735554365) |
| 阿兹克·艾格斯、死亡执政官 | Azik Eggers, Death Consul | [WebNovel 第 1147 章](https://www.webnovel.com/book/11022733006234505/44193703341910967) |
| 帕列斯·索罗亚斯德、莫贝特·索罗亚斯德 | Pallez Zoroast, Mobet Zoroast | [WebNovel 第 1062 章](https://www.webnovel.com/book/11022733006234505/43388973858487000)、[第 700 章](https://www.webnovel.com/ko/book/11022733006234505/40560261152694100) |
| 卡特琳娜·佩莱、雷达尔·瓦伦丁 | Katarina Pellè, Randall Valentinus | [WebNovel 第 589 章](https://www.webnovel.com/book/11022733006234505/39578690937479219)、[第 1030 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/joint-operations_43253243765120036) |
| 缇瑞艾、珞巴夫星 | Tirié, Planet Lorbath | [《宿命之环》第 1131 章英文正文](https://novelori.com/en/novels/lord-of-mysteries-2-circle-of-inevitability/chapters/1131/)、[第 1178 章英文正文](https://novelori.com/en/novels/lord-of-mysteries-2-circle-of-inevitability/chapters/1178/) |
| 阿里安娜、隐秘之仆 | Arianna, Servant of Concealment | [WebNovel 第 992 章《Arrodes’s Congratulations》](https://www.webnovel.com/book/11022733006234505/42894841343956175) |
| 不眠者、收尸人、战士途径 | Sleepless / Darkness, Corpse Collector / Death, Warrior / Twilight Giant | [诡秘世界官方英文研究手册](https://lomworld.com/handbook/en?categoryId=62) |
| 律师、仲裁人、怪物途径 | Lawyer / Black Emperor, Arbiter / Justiciar, Monster / Wheel of Fortune | [诡秘世界官方英文研究手册](https://lomworld.com/handbook/en?categoryId=62) |
| 窥秘人、通识者、耕种者、药师途径 | Mystery Pryer / Hermit, Savant / Paragon, Planter / Mother, Apothecary / Moon。官方英文手册将完美者写作 Perfector | [诡秘世界官方英文研究手册](https://lomworld.com/handbook/en?categoryId=62)、[英文百科序列名对照](https://lordofmysteries.wiki.gg/wiki/Pathways/List_of_Sequence_Names) |
| 猎人、刺客、罪犯、囚犯途径 | Hunter / Red Priest, Assassin / Demoness, Criminal / Abyss, Prisoner / Chained | [诡秘世界官方英文研究手册](https://lomworld.com/handbook/en?categoryId=62) |
| 不老魔女、镜中人 | Demoness of Unaging, Mirror Person | [WebNovel 续作《Unaging》](https://en.webnovel.com/book/25759730405792805/83117718538082611) |
| 折翼天使、冷血者 | Unwinged Angel, Cold-Blooded，检索别名 Coldblooded | [英文百科序列名称与别名](https://lordofthemysteries.fandom.com/wiki/Abyss_Pathway/Abilities) |
| 水银之蛇、命运长河 | Snake of Mercury, River of Fate | [WebNovel 第 403 章](https://www.webnovel.com/book/11022733006234505/38001786698647339)、[英文百科配方用语与别名](https://lordofmysteries.wiki.gg/wiki/Wheel_of_Fortune_Pathway/Advancement) |
| 高希纳姆、天灾女王 | Cohinem, Queen of Calamity | [WebNovel 第 568 章](https://www.webnovel.com/book/11022733006234505/39462125508294461) |
| 吉达斯、母巢 | Zedus, Brood Hive | [WebNovel 续作第 1148 章](https://www.webnovel.com/book/25759730405792805/84602053598434721)、[WebNovel 续作第 1156 章](https://www.webnovel.com/tr/book/lord-of-mysteries-2-circle-of-inevitability_25759730405792805/the-battle-of-consciousness_84718132740027736) |
| 伦堡、马锡、塞加尔、帕斯王国、哈加提王国 | Lenburg, Masin, Segar, Paz Kingdom, Haagenti Kingdom | [WebNovel 续作《Magazine》](https://www.webnovel.com/fr/book/25759730405792805/69312241899465148) |
| 巴纳摩港、帕斯河谷、费尔默咖啡 | Banamo Port, Paz Valley, Fermo coffee | [WebNovel 续作第 779 章](https://www.webnovel.com/book/25759730405792805/79447506445984466)、[WebNovel 第一部第 524 章](https://www.webnovel.com/pt/book/11022733006234505/39079292809834108) |
| 第一至第五纪、分期名称 | First Epoch 至 Fifth Epoch，保留 Age of Chaos、Dark Epoch 等通用名称 | [作者年表英文对照](https://lordofmysteries.wiki.gg/wiki/Archive%3ACuttlefish%27s_WeChat_Post%3A_%22An_Extremely_Simplified_Historical_Timeline_of_the_World_of_Mysteries%22) |
| 暗影世界、暗庐主人 | Tenebrous World, Master of the Shadow Cottage | [WebNovel 续作《Assistance》](https://www.webnovel.com/id/book/25759730405792805/84874214267477634)、[暗庐主人英文资料](https://lordofmysteries.wiki.gg/wiki/Master_of_the_Shadow_Cottage) |
| 拉克雷、达尔什湖 | Raklev, Lake Dalsh | [WebNovel 续作第 760 章](https://www.webnovel.com/book/lord-of-mysteries-2-circle-of-inevitability_25759730405792805/second-day_79215587741461681) |
| 普伊弗·索伦、佛蒙达·索伦 | Poufer Sauron, Vermonda Sauron | [WebNovel 续作第 372 章](https://www.webnovel.com/book/lord-of-mysteries-2-circle-of-inevitability_25759730405792805/primary-mission_73788456563690050) |
| 蒿里一脉、灵知会、拜血教、战争之红 | Haoli Lineage, Theosophy Order, Blood Sanctify Sect, Red of War | [英文宗门资料](https://lordofmysteries.wiki.gg/wiki/Haoli_Lineage)、[灵知会资料](https://lordofmysteries.wiki.gg/wiki/Theosophy_Order)、[拜血教资料](https://lordofmysteries.wiki.gg/wiki/Blood_Sanctify_Sect)、[军团名称用法](https://lordofmysteries.wiki.gg/wiki/Albus_Medici) |
| 祸书巨树、格里格尔 | Greatwood of Written Doom, Griegel | [英文百科阅读者配方术语](https://lordofmysteries.wiki.gg/wiki/White_Tower_Pathway/Advancement)、[英文百科秘祈人配方术语](https://lordofmysteries.wiki.gg/wiki/Hanged_Man_Pathway/Advancement) |
| 拉瓦章鱼、食宝石虫 | Lavos Squid, Gem-Devouring Worm | [英文章节配方术语汇总](https://lordofmysteries.wiki.gg/wiki/Door_Pathway/Advancement) |
| 卢米安·李 | Lumian Lee | [WebNovel 续作第 1 章](https://www.webnovel.com/book/25759730405792805/69219458274610268) |
| 梅丽莎、芙兰卡、特里尔 | Melissa, Franca, Trier | [WebNovel 续作第 1179 章](https://www.webnovel.com/pt/book/25759730405792805/84973045759919473) |
| 韦尔奇·麦格文、娜娅、霍伊大学 | Welch McGovern, Naya, Khoy University | [WebNovel 第一卷第 10 章](https://www.webnovel.com/ms/book/11022733006234505/31208676119346930) |
| 邓恩·史密斯、罗珊、黑荆棘安保公司、查尼斯门 | Dunn Smith, Rozanne, Blackthorn Security Company, Chanis Gate | [WebNovel 第一卷黑荆棘安保公司段落](https://www.webnovel.com/ms/book/11022733006234505/31208764703047427) |
| 老尼尔、莎莉丝特 | Old Neil, Celeste | [WebNovel 第一卷第 164 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/miserable-wretches_33320411932448578)、[英文百科拼写用法](https://lordofmysteries.wiki.gg/wiki/Old_Neil) |
| 常规途径和各序列 | 按途径及序列号定位，名称与本站主资料对照 | [常见英译对照表](https://lordofmysteries.wiki/pathways)、[序列名与别名](https://lordofmysteries.wiki.gg/wiki/Pathways/List_of_Sequence_Names)、[守知者常见英译](https://lordofthemysteries.fandom.com/wiki/Module%3ASequence/standard) |
| 舞蹈家、托钵僧侣、受契之人 | Dancer, Alms Monk, Contractee | [WebNovel 续作第 60 章](https://www.webnovel.com/tr/book/25759730405792805/69898344410965126) |
| 外神途径序列 | 对照英文社区常用术语，异名以本站所收标题为准，例如树神用 Tree God，保留 Valley God | [英文百科序列名及异名](https://lordofmysteries.wiki.gg/wiki/Pathways/List_of_Sequence_Names) |
| 风暴教会、风暴之渊教堂、教宗迦德二世 | Church of the Lord of Storms, Chasm of Storm Cathedral, Pontiff Gaard II | [WebNovel 第 1141 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/deep-winter_43991809008919246) |
| 月城、大祭司尼姆 | Moon City, High Priest Nim | [WebNovel 第 1218 章](https://www.webnovel.com/book/11022733006234505/44619374883038033) |
| 卷毛狒狒研究会 | Curly-Haired Baboons Research Society | [英文百科常用译名](https://lordofmysteries.wiki.gg/wiki/Curly-Haired_Baboons_Research_Society) |
| 塔罗会 | Tarot Club | [WebNovel 第 7 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/code-names_31208630753754859) |
| 冒险家互助会 | Adventurer Association | [WebNovel 第 614 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/adventurer-association_39794724839675705) |
| 第八局、莉雅·贝洛特、莱恩·维希埃尔、瓦伦泰·德·拉考特 | Bureau 8, Leah Bellot, Ryan Vitia, Valentine de Lacourt | [WebNovel 续作第 80 章](https://www.webnovel.com/book/lord-of-mysteries-2-circle-of-inevitability_25759730405792805/joint-investigation-team_70088800994391812)、[第 108 章](https://www.webnovel.com/book/lord-of-mysteries-2-circle-of-inevitability_25759730405792805/report_70385393165463906) |
| 心理炼金会、灵教团、血族 | Psychology Alchemists, Numinous Episcopate, Sanguine | [WebNovel 第 269 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/clues-to-the-psychology-alchemists_36368006388967804)、[第 1016 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/news-from-the-numinous-episcopate_43036251263134490)、[第 458 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/an-ancient-sanguine_38393669446853982) |
| 理想乡、乌托邦 | Avalon, Utopia | [摩斯苦修会总部英文用法](https://lordofmysteries.wiki.gg/wiki/Avalon)、[《宿命之环》第 1064 章](https://www.webnovel.com/book/lord-of-mysteries-2-circle-of-inevitability_25759730405792805/headquarters_83396506475888448)、[《诡秘之主》第 1345 章](https://www.webnovel.com/book/11022733006234505/46571606616630572) |
| 圣堂、宁静教堂、查尼斯门 | Holy Cathedral, Cathedral of Serenity, Chanis Gate | [WebNovel 第 19 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/sealed-artifacts_31208778930126601) |
| 白银之国、白银之城、新白银城 | Kingdom of Silver, City of Silver, New City of Silver | [WebNovel 第 137 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/city-of-silver_33091314903997847)、[第 138 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/giant-pathway_33091333946138847) |
| 弗萨克帝国、因蒂斯 | Feysac Empire, Intis | [弗萨克英文资料](https://lordofmysteries.wiki.gg/wiki/Feysac_Empire)、[因蒂斯英文资料](https://lordofmysteries.wiki.gg/wiki/Intis_Republic) |
| 费内波特、桑塔港、科利亚港、汉特岛 | Feynapotter, Port Santa, Port Colla, Hanth Island | [WebNovel 续作第 536 章](https://www.webnovel.com/book/lord-of-mysteries-2-circle-of-inevitability_25759730405792805/one-in-the-light-and-one-in-the-dark_76061355840432637)、[第 613 章](https://www.webnovel.com/book/lord-of-mysteries-2-circle-of-inevitability_25759730405792805/new-commission_77081839667311543)、[续作第 621 章《Hanth Island》](https://www.webnovel.com/book/lord-of-mysteries-2-circle-of-inevitability_25759730405792805/hanth-island_77244188760004564) |
| 鲁恩王国、阿霍瓦郡、廷根、霍伊大学 | Loen Kingdom, Awashire, Tingen, Khoy University | [WebNovel 第 1 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/crimson_31208015751346911) |
| 贝克兰德、皇后区、普利兹港、橡树岛 | Backlund, Empress Borough, Pritz Harbor, Oak Island | [WebNovel 第 8 章](https://www.webnovel.com/book/lord-of-mysteries_11022733006234505/a-new-era_31208642548136734) |

已出版英文版用于核对专名、拼写和版本。读者常用译名用于补充可检索别名。译稿依据本站资料独立措辞，情节依据及证据范围仍以对应主资料的出处为准。若英文出版版本的章节编号不同，须建立可验证的卷章对应关系。

组织名称优先采用已有作品译名，保留常见全称与简称。普通职衔、教会设施和宗教活动用自然英语表达，例如 `bishop`、`cathedral` 和 `Mass`。按机构及文化背景选择用词，保留该词在故事中的适用范围。

战士途径的布拉德尔采用 Bladel，神名用 God of Glory。见[《诡秘之主》第 1166 章英译](https://beyonder.pages.dev/read/lotm/webnovel/1166/)及[第 1168 章英译](https://beyonder.pages.dev/read/lotm/webnovel/1168/)。
