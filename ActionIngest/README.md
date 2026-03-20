# ActionIngest

`ActionIngest` は chat export / log file を読み込み、正規化・dedupe・chunking を行い、`organize.ingest.received` を Pub/Sub へ publish する CLI サービス。

## 必須 env

* `INGEST_WORKSPACE_ID`
* `GOOGLE_CLOUD_PROJECT`
* `PUBSUB_TOPIC_NAME`
* `PUBSUB_MODE`
  * `emulator` or `gcp`

`PUBSUB_MODE=emulator` のとき:

* `PUBSUB_EMULATOR_HOST`

`PUBSUB_MODE=gcp` のとき:

* `PUBSUB_ACCESS_TOKEN`
  * 省略時は Cloud Run / GCE metadata server から取得を試みる

## 任意 env

* `INGEST_INPUT_URI`
  * local file path, `gs://bucket/object.json`, `https://...`
* `INGEST_ASSET_BUCKET`
  * 画像アセットを保存する GCS bucket
  * 画像を含む export を処理する場合は必須
* `GCS_EMULATOR_HOST`
  * emulator mode で画像アセットを保存する場合に使用
* `INGEST_TARGET_CHUNK_TOKENS`
  * default: `6000`
* `INGEST_RESERVED_OUTPUT_TOKENS`
  * default: `512`
* `INGEST_PRIORITY`
  * default: `normal`
* `INGEST_TOPIC_PREFIX`
  * default: `topic:ingest`

## 使い方

```bash
cd ActionIngest
npm install
INGEST_WORKSPACE_ID=ws-1 \
GOOGLE_CLOUD_PROJECT=local-dev \
PUBSUB_TOPIC_NAME=mind-events \
PUBSUB_MODE=emulator \
PUBSUB_EMULATOR_HOST=127.0.0.1:8085 \
INGEST_ASSET_BUCKET=action-uploads-dev \
GCS_EMULATOR_HOST=http://127.0.0.1:4443 \
npm run dev -- --input /path/to/export.json
```

Cloud Run Job で `gs://...` を処理する例:

```bash
gcloud run jobs execute action-ingest \
  --region asia-northeast1 \
  --update-env-vars INGEST_INPUT_URI=gs://your-bucket/path/to/export.json,INGEST_WORKSPACE_ID=ws-1
```
