# Hướng Dẫn Thiết Lập CI/CD và Triển Khai RAG System Trên VPS

Tài liệu này hướng dẫn chi tiết từng bước để thiết lập máy chủ VPS (Ubuntu/Debian) và cấu hình GitHub Actions tự động kiểm thử (CI) và triển khai (CD) mã nguồn mỗi khi có commit mới vào nhánh `main`.

---

## 1. Tổng Quan Kiến Trúc CI/CD

```mermaid
graph LR
    Dev[Developer] -->|git push / PR| GH[GitHub Repository]
    subgraph GitHub Actions Runner
        CI[Job: CI<br/>Ruff, Mypy, Pytest, Next.js Build]
        CD[Job: CD<br/>SSH Action]
    end
    GH --> CI
    CI -->|Success on main| CD
    subgraph VPS Server
        SSH[OpenSSH :22]
        DeployScript[infra/scripts/deploy.sh]
        Compose[Docker Compose Prod]
        App[Postgres + MinIO + Backend + Frontend + Nginx]
    end
    CD -->|SSH Connect| SSH
    SSH --> DeployScript
    DeployScript --> Compose
    Compose --> App
```

---

## 2. Bước 1: Chuẩn Bị và Thiết Lập VPS

### 2.1. Yêu cầu hệ thống tối thiểu
- **Hệ điều hành**: Ubuntu 22.04 LTS / 24.04 LTS hoặc Debian 11 / 12 (64-bit).
- **Phần cứng**: Tối thiểu 2 vCPU, 2GB - 4GB RAM, 25GB SSD. (Kịch bản cài đặt sẽ tự động tạo thêm 4GB Swap RAM để đảm bảo không bị lỗi tràn RAM khi build).

### 2.2. Chạy Script Thiết Lập Tự Động
Đăng nhập vào VPS qua SSH bằng tài khoản `root`:
```bash
ssh root@<IP_VPS_CUA_BAN>
```

Tải và chạy script chuẩn bị môi trường:
```bash
# Tạo thư mục và tải script
mkdir -p /var/www/rag.mon-edu.uk/rag-system && cd /var/www/rag.mon-edu.uk/rag-system

# Chạy script setup (tự động cài Docker, Swap RAM, tường lửa UFW, và sinh SSH deploy key)
curl -fsSL https://raw.githubusercontent.com/<YOUR_GITHUB_USERNAME>/<YOUR_REPO_NAME>/main/infra/scripts/setup-vps.sh | bash
```
*(Hoặc nếu đã clone repo vào VPS: `bash infra/scripts/setup-vps.sh`)*

---

## 3. Bước 2: Clone Mã Nguồn và Cấu Hình Môi Trường Trên VPS

### 3.1. Clone Repository về VPS
```bash
cd /var/www/rag.mon-edu.uk/rag-system
git clone https://github.com/<YOUR_GITHUB_USERNAME>/<YOUR_REPO_NAME>.git .
```

### 3.2. Cấu hình biến môi trường Production
Tạo file `.env` từ file mẫu:
```bash
cp .env.production.example .env
nano .env
```

Điền các thông tin quan trọng:
1. `RAGAPP_GEMINI_API_KEY`: API Key của Google Gemini.
2. `POSTGRES_PASSWORD`: Mật khẩu cơ sở dữ liệu Postgres bảo mật.
3. `MINIO_ROOT_PASSWORD`: Mật khẩu admin của MinIO S3.
4. `RAGAPP_JWT_SECRET`: Chuỗi khóa ký JWT bí mật (tạo bằng lệnh `openssl rand -hex 32`).
5. `APP_PORT`: Mặc định là `3002` (kết nối qua host port 3002, tránh xung đột cổng 80 và tương thích với host reverse proxy Nginx).

---

## 4. Bước 3: Cấu Hình GitHub Secrets

Truy cập vào trang GitHub repository của bạn:
`Settings` -> `Secrets and variables` -> `Actions` -> nhấn **New repository secret**.

Thêm 4 secrets sau:

| Secret Name | Giá trị mẫu | Mô tả |
| :--- | :--- | :--- |
| `VPS_HOST` | `123.45.67.89` | Địa chỉ IP công khai hoặc tên miền của VPS. |
| `VPS_USERNAME` | `root` | Tài khoản SSH dùng để deploy (thường là `root`). |
| `VPS_PORT` | `22` | Cổng SSH của VPS (mặc định là `22`). |
| `VPS_SSH_KEY` | `-----BEGIN OPENSSH PRIVATE KEY----- ...` | Nội dung khóa riêng tư (Private Key) được in ra ở cuối script `setup-vps.sh` (hoặc xem lại bằng `cat /root/.ssh/rag_deploy_key`). |

> [!NOTE]
> Khóa bí mật `VPS_SSH_KEY` phải bao gồm cả dòng đầu `-----BEGIN OPENSSH PRIVATE KEY-----` và dòng cuối `-----END OPENSSH PRIVATE KEY-----`.

---

## 5. Bước 4: Kiểm Thử Quy Trình Tự Động Hóa

### 5.1. Khởi chạy thử nghiệm lần đầu bằng tay trên VPS
Để đảm bảo tất cả các container tải về và build thành công:
```bash
cd /var/www/rag.mon-edu.uk/rag-system
bash infra/scripts/deploy.sh
```
Sau khi hoàn tất, kiểm tra tình trạng hoạt động:
```bash
# Kiểm tra các container
docker compose -f infra/docker-compose.yml ps

# Kiểm tra healthcheck backend
curl http://localhost/api/health
```

### 5.2. Kích hoạt CI/CD tự động qua GitHub
1. Thực hiện một commit nhỏ hoặc tạo Pull Request trên GitHub.
2. Workflow **CI** sẽ chạy:
   - Kiểm tra mã nguồn Backend: `ruff check`, `mypy src`, `pytest --cov`, `evaluation harness`.
   - Kiểm tra mã nguồn Frontend: `npm run lint`, `npm run typecheck`, `npm run build`.
3. Khi merge commit vào nhánh `main`, sau khi CI chuyển xanh, workflow **CD - Deploy to VPS** sẽ tự động kích hoạt:
   - Kết nối SSH vào VPS.
   - Chạy `infra/scripts/deploy.sh`.
   - Kéo code mới nhất, build lại các dịch vụ, chạy Alembic migration và kiểm tra health check.

---

## 6. Bước 5: Cấu Hình Tên Miền và Chứng Chỉ SSL (HTTPS)

Nếu bạn có tên miền riêng (ví dụ: `rag.yourdomain.com`), bạn có thể cấu hình SSL miễn phí với Certbot:

### Cách 1: Sử dụng Nginx trên VPS làm Reverse Proxy SSL
```bash
# Cài đặt Nginx host và Certbot
apt install -y certbot python3-certbot-nginx

# Cấu hình APP_PORT trong /var/www/rag.mon-edu.uk/rag-system/.env là 3002
grep -q '^APP_PORT=' /var/www/rag.mon-edu.uk/rag-system/.env || echo 'APP_PORT=3002' >> /var/www/rag.mon-edu.uk/rag-system/.env
cd /var/www/rag.mon-edu.uk/rag-system && docker compose -f infra/docker-compose.yml up -d

# Tạo cấu hình Nginx host trỏ về port 3002
cat << 'CONF' > /etc/nginx/sites-available/ragapp
server {
    server_name rag.mon-edu.uk;
    location / {
        proxy_pass http://127.0.0.1:3002;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_read_timeout 300s;
    }
}
CONF

ln -s /etc/nginx/sites-available/ragapp /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx

# Cấp chứng chỉ SSL tự động
certbot --nginx -d rag.mon-edu.uk
```

### Cách 2: Sử dụng Cloudflare Proxy (Đơn giản nhất)
1. Trỏ DNS A Record của tên miền về IP VPS trên Cloudflare.
2. Bật đám mây màu cam (Proxy status: Proxied).
3. Trong tab SSL/TLS của Cloudflare, chọn chế độ **Flexible** hoặc **Full**. Hệ thống sẽ tự động có chứng chỉ HTTPS chuẩn 100%.

---

## 7. Các Lệnh Vận Hành & Khắc Phục Sự Cố Thường Gặp

### 7.1. Xem log thời gian thực của ứng dụng
```bash
cd /var/www/rag.mon-edu.uk/rag-system
# Xem log backend
docker compose -f infra/docker-compose.yml logs -f backend

# Xem log frontend
docker compose -f infra/docker-compose.yml logs -f frontend

# Xem log tất cả các dịch vụ
docker compose -f infra/docker-compose.yml logs -f --tail 100
```

### 7.2. Khởi động lại dịch vụ
```bash
cd /var/www/rag.mon-edu.uk/rag-system
docker compose -f infra/docker-compose.yml restart backend frontend
```

### 7.3. Rollback về phiên bản trước nếu gặp sự cố
Nếu một bản cập nhật trên `main` gặp sự cố, bạn có thể rollback nhanh ngay trên VPS:
```bash
cd /var/www/rag.mon-edu.uk/rag-system
# Xem danh sách commit gần nhất
git log --oneline -n 5

# Trả về commit mong muốn (ví dụ abc1234)
git checkout abc1234
docker compose -f infra/docker-compose.yml up -d --build
```
