# 智慧運算學院 統一入口（cgu-coic-portal）

網址：<https://cgu-coic-asset.github.io/portal/>

列出學院的各個系統（資產管理、研究空間門禁申請……）。入口清單不寫在這裡，存在空間門禁系統的後端（「空間門禁設定」試算表的「入口」分頁）；
Admin、Super 在入口頁右下角「編輯入口」登入後就能新增、排序、開放／暫停／隱藏。後端連不上時顯示這台瀏覽器上次存的訪客清單（不含限登入的入口）；從沒讀到過就顯示「暫時無法載入」。規則在 `portal-rules.js`（從 cgu-coic-space 的 `shared/portal.js` 複製）。

- 登入沿用空間門禁系統（同一個網域，登入資訊共用）。
- 推送 `main` 後 GitHub Actions 自動部署。
