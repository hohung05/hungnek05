# MochiPoly — Cờ Tỉ Phú Chuẩn Hasbro Classic

Ứng dụng web chơi **Cờ Tỉ Phú (Monopoly Classic)** phong cách dễ thương, tối ưu cho màn hình dọc điện thoại, hỗ trợ chơi nhiều người qua **Wi-Fi LAN**, **Internet / 4G**, **P2P (WebRTC)** hoặc **Offline** (đấu với Bot / chuyền máy).

---

## 1. Yêu cầu môi trường

- **Node.js 18+** (khuyến nghị 22 LTS).
- Trên Windows, các script `start.bat` / `start.ps1` sẽ tự động tìm Node.js trong các thư mục cài đặt phổ biến (bao gồm Node.js đi kèm Visual Studio nếu chưa thêm vào `PATH`).

---

## 2. Cách chạy nhanh

### Trên Windows (khuyên dùng)

- **Chạy ngay:** nhấp đúp **`start.bat`** (tự cài dependencies nếu thiếu, tự build giao diện `client/dist` nếu chưa có, rồi mở máy chủ tại cổng `3000`).
- **Hoặc dùng PowerShell (`start.ps1`):**

```powershell
.\start.ps1 -Mode start -Port 3000   # Build (nếu cần) và chạy server
.\start.ps1 -Mode dev                # Chạy đồng thời server (3000) và Vite HMR (5173)
.\start.ps1 -Mode build              # Build lại giao diện client/dist
.\start.ps1 -Mode test               # Chạy bộ kiểm thử luật chơi
.\start.ps1 -Mode install            # Cài đặt toàn bộ gói phụ thuộc
```

### Chạy thủ công (Windows / macOS / Linux)

```bash
npm run install:all && npm run build && npm start
```

Mở trình duyệt tại **`http://localhost:3000`**. Khi khởi động, terminal sẽ in sẵn địa chỉ **Local** và toàn bộ địa chỉ **Wi-Fi LAN** của máy chủ.

---

## 3. Cách kết nối điện thoại của bạn bè

### Cách 1: Cùng mạng Wi-Fi (LAN)
1. Chạy máy chủ bằng `start.bat` hoặc `npm start`.
2. Đảm bảo các điện thoại kết nối **cùng mạng Wi-Fi** với máy chạy server.
3. Mở link `http://192.168.x.x:3000` (in trên terminal) bằng trình duyệt điện thoại, **hoặc** tạo phòng trên máy tính → bật tùy chọn **Dùng link Wi-Fi LAN** trong phòng chờ để bạn bè quét **mã QR** vào thẳng phòng.
4. *Lưu ý Windows:* nếu điện thoại không truy cập được, hãy cho phép `node.exe` / cổng `3000` qua Windows Defender Firewall (mạng Private).

### Cách 2: Khác mạng / 4G (dùng ngrok)
1. Giữ máy chủ đang chạy ở cổng `3000`.
2. Mở terminal khác và chạy:
   ```bash
   ngrok http 3000
   ```
3. Mở link HTTPS mà ngrok cấp (ví dụ `https://xxxx.ngrok-free.app`), tạo phòng rồi gửi link mời `https://xxxx.ngrok-free.app/?room=XXXXXX` qua Zalo/Messenger cho bạn bè.

### Cách 3: Deploy online miễn phí (Render hoặc Docker)
- **Render:** đẩy mã nguồn lên GitHub, tạo **Blueprint** hoặc **Web Service** mới trên Render — dự án đã cấu hình sẵn [`render.yaml`](./render.yaml) (health check tại `/api/health`).
- **Docker:** dự án đã có sẵn [`Dockerfile`](./Dockerfile):
  ```bash
  docker build -t mochipoly .
  docker run -p 3000:3000 mochipoly
  ```

### Cách 4: Chế độ P2P (WebRTC) & Offline
- **P2P (WebRTC):** khi host tĩnh (không có Node server) hoặc người chơi chủ động chuyển sang **P2P WebRTC** ở màn hình chính, trò chơi kết nối trực tiếp qua PeerJS theo mã phòng (`mochipoly-room-XXXXXX`) mà không cần máy chủ riêng. *(Lưu ý: một số mạng 4G/NAT chặt có thể chặn WebRTC — khi đó hãy dùng Online Server qua LAN/ngrok/Render.)*
- **Offline — Đấu với Bot:** chơi ngay không cần mạng với các AI Bot tự động.
- **Offline — Chuyền máy (Pass & Play):** thêm 2–6 người chơi và chuyền cùng một chiếc điện thoại theo từng lượt.

---

## 4. Thông số chuẩn Hasbro Gaming Monopoly Classic (C1009)

Trò chơi áp dụng đúng bộ thông số chuẩn của **Hasbro Gaming Monopoly Classic (C1009, 40 ô)**:

- **Số người chơi:** 2–6 người (hỗ trợ người thật + Bot).
- **Tiền khởi điểm:** **$1,500** mỗi người.
- **Qua / dừng ô GO:** nhận **+$200**.
- **Thuế:** Income Tax **$200** (ô 4), Luxury Tax **$100** (ô 38).
- **Giá đất & tiền thuê:** đúng chuẩn 40 ô từ *Mediterranean Avenue* (**$60**, KS $250) đến *Boardwalk* (**$400**, KS $2,000); đủ bộ màu chưa xây nhà nhân **2×** tiền thuê cơ bản.
- **Ngân hàng:** giới hạn **32 nhà** và **12 khách sạn**; áp dụng luật **xây đều / bán đều** trong cùng nhóm màu.
- **Thế chấp & chuộc:** giá trị thế chấp = 50% giá mua; chuộc lại trả **+10% lãi** (làm tròn lên, ví dụ *Park Place* $175 → **$193**, *Electric Company / Water Works* $75 → **$83**).
- **Bộ bài:** đủ **16 lá Cơ Hội (Chance)** (gồm 2 lá đến Nhà Ga gần nhất ×2 tiền thuê) và **16 lá Khí Vận (Community Chest)**.
- **Đấu giá:** từ chối mua ô đất trống sẽ mở đấu giá cho toàn bàn.
- **Ở tù:** tung đôi để thoát, nộp phạt **$50** (tối đa 3 lượt), hoặc dùng thẻ *Ra Tù Miễn Phí*; tung đôi 3 lần liên tiếp vào tù.
