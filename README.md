# Nhiệm vụ 4 — Mô hình hóa dạng ô lưới (Grid Modeling & Visualization)

Ứng dụng web trực quan hóa việc giải **Bài toán người bán hàng (TSP)** trên một **lưới 2D W × H** bằng **PSO rời rạc (Discrete Particle Swarm Optimization)**. Mỗi thành phố chiếm một ô lưới; lộ trình `gBest` được vẽ lại sau từng vòng lặp để người xem thấy rõ quá trình đi từ vòng tour chằng chịt, nhiều giao cắt đến chu trình kín gần tối ưu, gần như không còn giao cắt.

Có hỗ trợ **vật cản** (ô cấm) — mô phỏng bài toán lập đường cho robot/xe giao hàng trong kho hoặc thành phố có chướng ngại.

---

## 1. Cách chạy

Không cần cài đặt, không cần build, không dùng thư viện ngoài.

**Cách nhanh nhất:** mở trực tiếp `index.html` bằng trình duyệt (Chrome, Edge, Firefox, Safari).

**Cách khuyến nghị khi muốn kiểm tra kỹ:**

```bash
cd nhiem-vu-4-grid-tsp
python -m http.server 8000
```

Mở `http://localhost:8000`.

> Ứng dụng dùng JavaScript thuần + Canvas 2D, các script cổ điển (`<script src>`) nên chạy được cả với giao thức `file://`.

---

## 2. Cấu trúc dự án

```
nhiem-vu-4-grid-tsp/
├── index.html        # Bố cục giao diện, bảng điều khiển
├── styles.css        # Giao diện tối "phòng thí nghiệm bản đồ"
├── js/
│   ├── rng.js        # Sinh số ngẫu nhiên có seed (mulberry32), shuffle, tiện ích
│   ├── grid.js       # Mô hình lưới: sinh vật cản, đặt thành phố, ma trận khoảng cách, Dijkstra
│   ├── pso.js        # PSO rời rạc cho hoán vị + 2-opt có ngân sách + đếm giao cắt
│   ├── render.js     # Vẽ bản đồ (2 lớp tĩnh/động) và biểu đồ hội tụ
│   └── app.js        # Điều khiển UI, animation, tua thời gian, xuất PNG/CSV
└── README.md
```

---

## 3. Mô hình hóa dạng ô lưới

### 3.1. Không gian lưới

- Lưới kích thước `W × H` ô (mặc định `20 × 20`, cho phép `8..40`).
- Mỗi ô có tọa độ nguyên `(x, y)` với `0 ≤ x < W`, `0 ≤ y < H`.
- Thành phố `i` nằm tại tâm ô `(x_i, y_i)`, được vẽ thành nút tròn nổi bật và đánh số `1..n`.
- Thành phố `1` đóng vai trò **kho / điểm xuất phát**. Chu trình luôn được chuẩn hóa để bắt đầu tại thành phố `1` và có chiều cố định, tránh việc nút xuất phát "nhảy" giữa các vòng.

### 3.2. Hàm khoảng cách

Với hai thành phố `a = (x_a, y_a)`, `b = (x_b, y_b)`:

| Thước đo | Công thức | Ghi chú |
|---|---|---|
| Euclid | `d(a,b) = √((x_b−x_a)² + (y_b−y_a)²)` | Khoảng cách đường chim bay, đơn vị ô |
| Manhattan | `d(a,b) = |x_b−x_a| + |y_b−y_a|` | Số bước đi theo trục ngang/dọc |

### 3.3. Vật cản

- Mật độ vật cản `0..35%` tổng số ô, sinh thành từng "đám" (blob) để giống chướng ngại thực tế thay vì nhiễu rời rạc.
- Thành phố chỉ được đặt trong **thành phần liên thông 4 hướng lớn nhất** của các ô trống, nên bản đồ sinh ra luôn liên thông.
- Khi có vật cản, khoảng cách giữa hai thành phố là **chi phí đường đi ngắn nhất trên lưới** (Dijkstra):
  - Manhattan: 4 láng giềng, mỗi bước giá 1.
  - Euclid: 8 láng giềng, bước chéo giá `√2`, **không cho cắt góc** qua khe hở.
- Đường đi thực tế được lưu lại để vẽ đúng lộ trình vòng qua vật cản.
- Người dùng có thể **tự vẽ/xóa vật cản** trên bản đồ. Thao tác đặt vật cản sẽ bị từ chối nếu nó nằm trên ô thành phố hoặc làm cô lập một thành phố.

Mục tiêu tối ưu:

```
min f(π) = Σ_{i=1..n} d(π_i, π_{i+1}),  với π_{n+1} = π_1
```

trong đó `π` là một hoán vị của `1..n`.

---

## 4. Thuật toán

### 4.1. PSO rời rạc cho TSP

Mỗi hạt là một **hoán vị** các thành phố (một tour). Vận tốc không phải vector số thực mà là **chuỗi phép hoán vị (swap)** — ký hiệu `V_i`.

Cập nhật mỗi vòng:

```
V_i ← w · V_i  ⊕  c₁r₁ · (pBest_i ⊖ x_i)  ⊕  c₂r₂ · (gBest ⊖ x_i)
x_i ← x_i ⊕ V_i
```

Trong cài đặt:

1. **Quán tính:** giữ lại từng swap cũ với xác suất `w`.
2. **Nhận thức:** tính chuỗi swap biến tour hiện tại thành `pBest`, giữ từng swap với xác suất `min(0.95, c₁/3)`.
3. **Xã hội:** tính chuỗi swap biến tour hiện tại thành `gBest`, giữ từng swap với xác suất `min(0.95, c₂/3)`.
4. **Đột biến:** thêm 1–2 swap ngẫu nhiên với xác suất tăng dần khi lâu không cải thiện, giúp thoát cực trị địa phương.
5. Áp dụng toàn bộ chuỗi swap để tạo tour mới; cập nhật `pBest` và `gBest` nếu tốt hơn.

Tham số mặc định: `30` hạt, `w = 0.72`, `c₁ = 1.5`, `c₂ = 1.6`, `400` vòng.

### 4.2. Tinh chỉnh 2-opt có "ngân sách"

Nếu chạy 2-opt đầy đủ sau mỗi vòng, lộ trình gần như tối ưu chỉ sau 2–3 vòng và animation mất ý nghĩa. Vì vậy 2-opt được **rải đều**:

- Cứ `E = max(2, round(maxIter / 40))` vòng (mặc định `400 → 10 vòng`) mới gọi 2-opt một lần.
- Mỗi lần chỉ chấp nhận tối đa `k` cải thiện (với `n ≤ 16` thì `k = 1`, ngược lại `k = 2`).
- Một bước 2-opt đảo đoạn `[i+1..j]` khi:

```
Δ = d(a,c) + d(b,d) − d(a,b) − d(c,d) < 0
```

Nhờ cách chia ngân sách này, `gBest` giảm dần qua hàng trăm vòng, đủ chậm để quan sát bằng mắt nhưng vẫn đạt kết quả gần tối ưu ở cuối.

### 4.3. Đếm giao cắt

- Vẽ dây cung nối tâm các thành phố theo thứ tự tour.
- Hai cạnh `(a,b)` và `(c,d)` cắt nhau nếu giao điểm nằm **thực sự bên trong** cả hai đoạn (không tính điểm đầu mút).
- Số giao cắt là một chỉ số trực quan cho chất lượng tour Euclid: tour tối ưu không có giao cắt.

### 4.4. Tái lập kết quả

- Bản đồ sinh từ `seed` chuỗi (mặc định `grid-4`).
- PSO dùng seed dẫn xuất từ seed bản đồ + kích thước + thước đo + số thành phố.
- Cùng seed và cùng tham số ⇒ cùng bản đồ, cùng quá trình chạy.

---

## 5. Tính năng trực quan hóa

| Nhóm | Chức năng |
|---|---|
| Bản đồ | Lưới W×H, nhãn tọa độ, vật cản gạch chéo, thành phố đánh số, kho/xuất phát màu xanh |
| Lộ trình | Vẽ `gBest` theo từng vòng; mũi tên chiều đi; dây cung nối tâm; đánh dấu giao cắt bằng dấu × |
| Vật cản | Tự vẽ/xóa bằng chuột, chống cô lập thành phố, xóa toàn bộ, cảnh báo khi mất liên thông |
| Điều khiển | Chạy/Tạm dừng, từng bước, chạy lại, tốc độ 1–120 vòng/giây |
| Thời gian | Thanh tua tới bất kỳ vòng nào, chế độ "bám theo vòng mới nhất" |
| Biểu đồ | Đường hội tụ `gBest` (trục trái) và số giao cắt (trục phải), marker vòng đang xem |
| Số liệu | Vòng hiện tại, `gBest`, % cải thiện so với vòng 0, số giao cắt, trạng thái liên thông |
| Xuất | Ảnh PNG của bản đồ, CSV gồm lịch sử hội tụ + thứ tự thành phố của tour đang xem |

Phím tắt: `Space` chạy/tạm dừng, `→` tiến một vòng (khi không focus vào ô nhập liệu).

---

## 6. Kết quả thực nghiệm

Cấu hình: lưới `20 × 20`, `14` thành phố, mật độ vật cản `12%`, `30` hạt, `400` vòng, `w = 0.72`, `c₁ = 1.5`, `c₂ = 1.6`, Euclid.

| Seed | gBest ban đầu | gBest cuối | Cải thiện | Giao cắt (đầu → cuối) |
|---|---:|---:|---:|---:|
| grid-4 | 126.43 | 74.53 | 41.1% | 4 → 0 |
| alpha | 130.57 | 73.11 | 44.0% | 6 → 0 |
| beta | 103.25 | 78.77 | 23.7% | 2 → 0 |
| gamma | 117.15 | 61.94 | 47.1% | 10 → 0 |
| delta | 145.98 | 81.36 | 44.3% | 13 → 1 |
| omega | 137.50 | 77.46 | 43.7% | 7 → 0 |
| tsp-01 | 119.01 | 75.70 | 36.4% | 2 → 0 |
| tsp-02 | 147.88 | 77.36 | 47.7% | 8 → 0 |
| tsp-03 | 129.74 | 78.53 | 39.5% | 6 → 0 |
| tsp-04 | 123.74 | 64.38 | 48.0% | 8 → 0 |
| hanoi | 127.98 | 76.77 | 40.0% | 9 → 0 |
| saigon | 142.23 | 76.08 | 46.5% | 5 → 0 |

Không có vật cản (Euclid, cùng 14 thành phố):

| Seed | Ban đầu | Cuối | Cải thiện | Giao cắt |
|---|---:|---:|---:|---:|
| grid-4 | 94.68 | 60.54 | 36.1% | 4 → 0 |
| gamma | 137.25 | 70.90 | 48.3% | 6 → 0 |
| delta | 101.69 | 65.65 | 35.4% | 5 → 0 |

Kiểm tra các cấu hình biên:

| Cấu hình | Ban đầu | Cuối | Cải thiện | Giao cắt |
|---|---:|---:|---:|---:|
| 40×8, 30 TP, 35% vật cản, Euclid | 226.71 | 87.56 | 61.4% | 56 → 0 |
| 8×8, 30 TP, 20% vật cản, Manhattan | 136.00 | 52.00 | 61.8% | 59 → 0 |
| 30×18, 20 TP, 25% vật cản, Manhattan | 354.00 | 160.00 | 54.8% | 35 → 1 |
| 12×12, 8 TP, không vật cản, Euclid | 42.47 | 39.11 | 7.9% | 0 → 0 |

Nhận xét:

- Với 14 thành phố, ứng dụng thường đạt **0 giao cắt** và giảm **35–48%** tổng độ dài so với tour khởi tạo.
- Bản đồ càng nhiều vật cản, khoảng cách đường đi càng lớn hơn khoảng cách Euclid thuần, nhưng lộ trình vẫn bám theo ô trống và quay về kho.
- Trường hợp ít thành phố (8 TP) tour ngẫu nhiên đã khá tốt nên mức cải thiện thấp hơn — phù hợp với kỳ vọng.

---

## 7. Gợi ý kịch bản trình diễn

1. Mở ứng dụng với mặc định `20 × 20`, `14` thành phố, `12%` vật cản, seed `grid-4`.
2. Nhấn **▶ Chạy** và quan sát bản đồ + biểu đồ: tour ban đầu chằng chịt, số giao cắt giảm dần, đường hội tụ đi xuống.
3. Kéo thanh **Dòng thời gian** về vòng 0 rồi bật **Bám theo vòng mới nhất** để so sánh trước/sau.
4. Bật **✎ Sửa vật cản**, kéo chuột tạo một bức tường chắn giữa bản đồ; nhả chuột để hệ thống tính lại ma trận khoảng cách và khởi tạo PSO mới. Thử chặn một ô có thành phố để thấy thông báo từ chối.
5. Đổi **Manhattan** và so sánh hình dạng lộ trình (các đoạn gấp khúc theo trục).
6. Nhấn **↓ PNG** và **↓ CSV** để lấy minh chứng kết quả.

---

## 8. Hạn chế và hướng mở rộng

- TSP là bài toán NP-khó; PSO + 2-opt chỉ cho **lời giải gần tối ưu**, không đảm bảo tối ưu toàn cục.
- Số giao cắt trong chế độ có vật cản được tính trên **dây cung nối tâm thành phố**, không phải trên đường đi uốn theo ô; vì vậy có thể còn 1 giao cắt "danh nghĩa" dù đường đi thực tế không cắt nhau.
- Chưa hỗ trợ nhiều kho, giới hạn tải trọng, hay cửa sổ thời gian (bài toán VRPTW).
- Có thể mở rộng: nhiều kho (mTSP), vật cản có chi phí khác nhau, so sánh PSO với ACO/GA, lưu/đọc cấu hình bản đồ.

---

## 9. Kiểm thử đã thực hiện

- Không có lỗi console ở các cấu hình `8×8 → 40×8`, `20×20`, `30×18`, cả Euclid và Manhattan.
- Chạy đủ 400 vòng, dừng đúng trạng thái "hoàn tất", `gBest` ổn định sau vòng cuối.
- Tua thời gian về vòng 0 và bám lại vòng mới nhất hoạt động đúng.
- Vẽ/xóa vật cản cập nhật đúng số ô cấm, tính lại ma trận và reset PSO; chặn ô thành phố bị từ chối.
- Xuất PNG (kích thước theo canvas) và CSV (lịch sử hội tụ + tour) thành công.
- Giao diện không tràn ngang; bản đồ tự co theo chiều cao cửa sổ.
