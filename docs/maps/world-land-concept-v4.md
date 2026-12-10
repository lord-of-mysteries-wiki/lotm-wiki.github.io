# 陆地底图 v4

[参考底图](world-land-concept-v4.png)由 ImageGen 生成，构图参考阙憾空城 2020 同人世界地图及 Natural Earth 1:110m 陆地数据。图中大陆比例、海岸和灾变后的地貌均为示意。国家方位及推演边界见[地图依据](北大陆地形与国界推演.md)。

从仓库根目录重建网页几何：

```sh
python3 tools/trace-reference-map.py docs/maps/world-land-concept-v4.png source/_data/world_map_reference_layout.json source/_data/world_map_geometry.json
```
