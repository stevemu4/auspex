# 包材图鉴

从周边策划室打开 `/merch/packaging`，沿用私享房间账号与案卷可见范围。页面和搜索接口都在服务端校验权限。无需创建表，浏览和检索不改写案卷。公开仓库仅含占位清单。

## 收录与评分

- 从周边清单收录主题包材及 `lib/packaging/spec.json` 列出的周边品类。按品牌、项目和品名关联图片。合照有标识，整张图一起评估。
- 每次进入页面会核对当前可见案卷的版本，读取包材、物料说明和已归类的包材图片。按案卷和品类补齐缺项，保留原清单内的多个款式。文本抽取可能漏掉非标准名称。仅有项目配图时不能确认单件归属，不打分。
- 用中文 CLIP 模型对比三组正反描述，将差值在本次图片集合中的百分位折算为主体清晰、设计辨识、构图配色三项，按 35%、40%、25% 加权为视觉参考分。资料完整度单列。分数用于挑选参考图，无法推断销量、成本和市场喜好。图库变化可能影响相对分。
- 搜索会区分文字命中和视觉相似，识别品牌别名、年份和品类。指定颜色时按整图像素占比辅助排序，背景色也会影响结果。以图找相似会排除同一张原图。进入详情时可以切换图片，比较最多六件。图库内找相似使用向量，上传参考图仅比较配色。收藏按账号保存在本机浏览器，退出前请导出需要长期保留的简报。
- 搜索词通过标准输入交给本机进程。运行时无需模型服务、联网或 API 密钥。单个 Node 进程同时只接受一次文本推理，超时为 12 秒。推理不可用时展示降级提示。索引缺失、格式校验失败或图片关联清单不匹配时只启用关键词模式。

## 准备可选的本地图像索引

在已按公司流程装入私有清单、图片的应用根目录执行。选择应用目录之外的受限路径。示例用 Python 3.12 和经校验的固定版本 ONNX 模型。仅安装时需要下载依赖和公开权重。模型、索引、私有数据不入 Git。

```bash
set -eu
umask 077
export AUSPEX_PACKAGING_HOME="$HOME/.auspex-packaging/v3-$(date +%Y%m%d-%H%M%S)"
AI="$AUSPEX_PACKAGING_HOME"
mkdir -p "$AI"
python3.12 -m venv "$AI/env"
export AUSPEX_PACKAGING_PYTHON="$AI/env/bin/python"
"$AUSPEX_PACKAGING_PYTHON" -m pip install --only-binary=:all: -r scripts/packaging/requirements.txt
cp scripts/packaging/packaging_ai.py "$AI/"
base=https://huggingface.co/Xenova/chinese-clip-vit-base-patch16/resolve/f26904860903e70e050b8f48255e5f48401816e9
curl -fL "$base/onnx/model_quantized.onnx" -o "$AI/model_quantized.onnx"
curl -fL "$base/tokenizer.json" -o "$AI/tokenizer.json"
"$AUSPEX_PACKAGING_PYTHON" "$AI/packaging_ai.py" build "$PWD"
```

应用服务进程需读取上述两个绝对路径变量。将目录置于 Web 根目录之外，给运行账户只读和执行权限。构建脚本核验两项 SHA-256，读取 `lib/merch/{catalog,photos}.json` 和 `merch-assets/full`，成功后原子替换 `index.json`。更新图片、清单、模型、评分提示或索引格式时，重新生成索引。即使同名图替换也要重建。新案卷只进入文本与项目视图，完成清单配图关联和重建后才有单品 AI 分。首次导入前应验证权重使用范围和运行资源。

## 验证与回退

运行 `npm run test:unit`、`npm run lint`、`npm run build -- --webpack`、`node_modules/.bin/tsc --noEmit`。公司清单另跑 `npm run test:datasets`。未登录时页面显示登录入口，两个 API 均应返回 401。授权账号检查按项目、搜索、找相似、六件比较、无图记录、查看案卷与来源。仅关闭 AI 时取消两个路径变量并重启应用。v3 指纹包含评分提示、预处理版本、品类规则和图文关联。保留上一个索引目录，完整回退时一并切回上一版本、配套清单和原索引目录，保留私有图片和数据，不执行数据库回滚。

## 资源受限的服务

公司 Web 服务使用离线提取的文本子图。构建机另装 `onnx==1.20.1`，对已校验的完整模型执行 `"$AUSPEX_PACKAGING_PYTHON" "$AI/packaging_ai.py" extract-text`，会生成带固定摘要校验的 `text.onnx`。将此文件和分词器、脚本、索引放在运行目录后，搜索只加载文字编码器。完整模型用于离线索引。更新时再次比对文本向量和内存峰值。Linux cgroup v2 余量不足 240 MiB 时，文本推理会退回关键词搜索。图片分数与相似图查询仍可使用。
