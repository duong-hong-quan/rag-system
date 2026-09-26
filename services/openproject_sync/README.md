# OpenProject Sync Microservice (Standalone Worker)

Dịch vụ độc lập chuyên trách đồng bộ dữ liệu từ hệ thống OpenProject, được thiết kế để triển khai trực tiếp trên máy chủ hoặc container có địa chỉ IP được cấp phép (hoặc có kết nối mạng VPN WireGuard tới OpenProject).

---

## 1. Kiến trúc Hoạt động

1. **Service Sync (chạy trên IP được cấp phép)**:
   - Kết nối trực tiếp tới OpenProject REST API v3 để tải Work Packages, Comments, Attachments và danh sách Members.
   - Định dạng tài liệu sang Markdown tối ưu cho cả BM25 và Vector Embeddings.
   - Phục vụ API REST cho Web Backend chính gọi vào.
2. **Main Web Backend (`ragapp`)**:
   - Gọi sang Sync Service này qua HTTP (`RAGAPP_OPENPROJECT_SYNC_SERVICE_URL`).
   - Nhận dữ liệu markdown và thành viên, sau đó chạy Ingestion Pipeline (Chunking, Vector Embeddings) và lưu trữ vào PostgreSQL (pgvector) + MinIO S3 của ứng dụng.

---

## 2. Hướng dẫn Triển khai trên Máy chủ IP Được Cấp Phép

### Cách 1: Sử dụng Docker Compose (Khuyến nghị)
Sao chép thư mục `services/openproject_sync/` sang máy chủ được cấp phép:
```bash
cd services/openproject_sync
docker compose -f docker-compose.standalone.yml up -d --build
```
Kiểm tra sức khỏe dịch vụ:
```bash
curl http://localhost:8001/health
# {"status":"ok","service":"openproject-sync-worker"}
```

### Cách 2: Chạy trực tiếp bằng Python
```bash
cd services/openproject_sync
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8001
```

---

## 3. Cấu hình trên Web Service Chính (`backend`)

Tại máy chủ Web chính (nơi chạy ứng dụng RAG Web):
Thêm hoặc chỉnh sửa biến môi trường trong file `.env`:
```env
# URL của máy chủ IP được cấp phép (thay IP_MAY_CHU_DUOC_CAP_PHEP bằng IP thực tế)
RAGAPP_OPENPROJECT_SYNC_SERVICE_URL=http://<IP_MAY_CHU_DUOC_CAP_PHEP>:8001
```

Khởi động lại backend:
```bash
docker compose restart backend
```
Khi người dùng bấm "Đồng bộ OpenProject" trên giao diện Web, backend sẽ tự động ủy quyền lệnh tải dữ liệu qua Service Sync trên IP được cấp phép.
