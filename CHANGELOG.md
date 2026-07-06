# CHANGELOG - 狼人殺網頁主持器

## [v0.0.11.3.1] - 2026-07-06 (Stream-safe Simple Host Layout & One-page Integration)

本版本為 v0.0.11.3.1 直播安全簡化主持介面版（Stream-safe Simple Host Layout），依據「先決定觀眾能看什麼，再決定觀眾能做什麼」與「讓不熟電腦的主播只開一個網頁就能輕鬆主持」的原則，對桌面端的主持介面進行了徹底的一頁式重構與隱私遮罩升級。

### 🌟 核心功能與介面重構 (One-page Layout & Stream-safe Masking)
1. **一頁式整合主持介面 (One-page Simple Host Layout)**：
   - 重構 `index.html` 與 `renderAll()` 邏輯，預設模式下整合呈現**上方公開戰況板 (`#publicBattleBoard`)** 與**下方簡化主持操作區 (`#simpleHostControls`)**。
   - 主播不再需要於不同視窗或複雜後台之間頻繁切換，單一網頁即可掌握遊戲進度與現場看板。
2. **直播安全防劇透隱私遮罩 (Stream-safe Secret Masking)**：
   - 預設在遊戲開始後，自動遮蔽所有玩家角色、陣營、夜晚行動目標與預言家查驗結果（顯示為 `🔒 隱藏` 或收合在隱私框中）。
   - 主播即使直接開台直播或投影瀏覽器畫面，亦不會一眼露出秘密資訊而劇透。
   - 頂部設有醒目的 `👁️ 顯示隱私身分` 一鍵切換鈕，展開時附帶紅色「⚠️ 直播安全警語」，隨時可短暫查看或覆盤。
3. **全局動作監聽架構重構 (`setupActionContainerListeners`)**：
   - 將手機與主持端按鈕事件監聽升級為文檔及多容器委派機制，確保一頁式介面中所有 CTA 互動按鈕皆能 100% 靈敏觸發。

---

## [v0.0.11.3] - 2026-07-06 (Public Display Prototype & Privacy Boundary)

本版本為 v0.0.11.3 公開資訊面板原型版（Public Display Prototype），依據《`werewolf_next_version_and_long_term_plan.md`》——「先決定觀眾能看什麼，再決定觀眾能做什麼」的核心指導方針，打造實況投影專屬視角與安全資料過濾邊界。

### 🌟 核心功能與架構變更 (Public Display & Privacy Isolation)
1. **實作資料過濾層 (`getPublicDisplayState`)**：
   - 在資料層建立嚴格隔離，過濾出僅包含 `phase`, `dayNumber`, `players (id, name, alive)`, `lastNightPublicResult (不含死因與女巫用藥)`, `voteProgress`, `votePublicResult`, `winner`, `publicDeathLog` 的純淨物件。
   - 徹底杜絕角色 (`role`)、陣營 (`team`)、夜晚秘密行動、女巫解藥/毒藥狀態與個別票型流出至公開視角。
2. **支援 `view=display` 視角切換與專屬 UI 渲染 (`renderPublicDisplay`)**：
   - 當 URL 攜帶 `?view=display` 時，自動隱藏所有主持人控制項、玩家手機端操作卡片與 DEV 面板。
   - 採用深色 Cyber/Neon 美學，呈現適合大螢幕與 OBS 實況投影的「存活／死亡玩家網格」與「動態戰局公告橫幅」。
3. **視角分流與主渲染優化 (`renderAll`)**：
   - 區分 Host/Player 一般視角與 Display 實況視角，確保操作與投影互不干擾，為未來的 Socket.IO 多人連線與觀眾端打下穩固根基。

---

## [v0.0.11.2] - 2026-07-06 (Playtest Lockdown & Host Guidance Checkpoint)

本版本為 v0.0.11.2 封測鎖定版（Playtest Lockdown），目標是把 v0.0.11.1 驗收成真正可玩、主持人完全不迷惘的穩定 Checkpoint。本版不追求長出新功能，而是落實「長出信心」。

### 🎯 核心體驗與引導強化 (Host Guidance & Playtest Polish)
1. **補強手機端主持人分步引導文案**：
   - 於所有主持階段（看身分、狼人、預言家、女巫、天亮、討論、投票與結果）加入清晰明確的提示語，指引主持人下一步該按哪裡、要叫醒誰、以及該階段之秘密與公開權限界限。
2. **投票資訊顯示與狀態明朗化**：
   - 投票面板中明確顯示「未投票玩家（待投）」在上、「已投票玩家（已投 ✓）」在下的排序。
   - 保守顯示投票結果：正式玩家畫面僅呈現得票數與放逐名單，不預設公開誰投給誰，保留 Host / DEV 診斷權限。
3. **女巫雙藥互斥警語與除錯遮罩管控**：
   - 女巫用藥卡片明確標示「解藥：可用/已使用｜毒藥：可用/已使用」，並加上醒目警語「標準規則下，女巫同一夜不可同時使用解藥與毒藥。」
   - 確保工程除錯遮罩（Debug Overlay）與 DEV 面板僅在攜帶 `?dev=true` 或 `?mobileDebug=true` 時開啟，一般開啟維持純淨畫面。

---

## [v0.0.11.1] - 2026-07-06 (Stable Candidate & UX Refinement)

本版本為 v0.0.11 的穩定候選版（Stable Candidate），專注於清理架構殘留、解決操作盲區與完備手機端 UX 體驗，不增加額外干擾功能。

### 🚀 UX 優化與穩定性升級
1. **投票者清單排序優化**：
   - 於手機端與電腦端投票面板中，將「未投票玩家」自動排序於清單最上方，優先呈現。
   - 當主持人完成某位玩家的投票送出後，該玩家自動標記「已投 ✓」並沉入清單底部，系統自動將下一位未投票玩家遞補為預設選擇，大幅增強主持順暢度。
2. **女巫藥水互斥與不毒選項完備**：
   - 手機端「選擇毒藥目標」網格中首位新增專屬「不使用毒藥」卡片，隨時可一鍵取消毒藥。
   - 實現「解藥」與「毒藥」 UI 選擇雙向自動互斥切換，徹底杜絕「又救又毒」造成的衝突卡死。
3. **架構殘留清理與標註**：
   - 全面盤點並標註過往依賴原生 `<select>` 與 `handleMobileAction` 的舊版殘留函式，確認主線手機操作 100% 走 `handleMobileIntent` 與 Target Cards 網格。

---

## [v0.0.11] - 2026-07-06 (Mobile UI Stabilization & Architecture Refactoring)

本次改版旨在徹底解決過往手機端 UI 在實戰或測試中頻繁出現的觸控卡死、選單無法點擊、按鈕沒反應等嚴重問題。我們揚棄了「小補丁（Patch）」的短視做法，從前端互動架構與事件流程著手，進行了全面的系統重整。

### 🚀 重大架構升級 (Architectural Enhancements)

1. **實作 Mobile Intent Dispatcher（行動端意圖分發架構）**
   - 移除原先分散於各個渲染卡片中、依賴中文字串或 DOM 查詢的 `onclick` / `data-mobile-action` 判斷。
   - 建立統一的 `handleMobileIntent(intent, payload)` 分發中心，支援以下核心意圖：
     - `ADD_PLAYER`, `FILL_TEST_PLAYERS`, `START_GAME`, `NEXT_PHASE`, `RESET_GAME`
     - `PREVIOUS_NIGHT_STEP`, `SKIP_NIGHT_STEP`, `NEXT_NIGHT_STEP`
     - `SELECT_WOLF_TARGET`, `SUBMIT_WOLF_TARGET`
     - `SELECT_SEER_TARGET`, `SUBMIT_SEER_TARGET`
     - `SELECT_WITCH_SAVE`, `SELECT_WITCH_POISON`, `SUBMIT_WITCH_ACTION`
     - `SELECT_VOTE_VOTER`, `SELECT_VOTE_TARGET`, `SUBMIT_VOTE`, `RESOLVE_VOTE`, `AUTO_FILL_VOTES`
   - 此設計大幅降低了渲染層與業務邏輯層的耦合，確保操作意圖精準傳遞。

2. **實作 Mobile Draft State（手機暫存狀態模組）**
   - 建立全局物件 `mobileDraft`，專門管理夜晚與投票階段使用者在手機端選擇的暫存目標 (`wolfTargetId`, `seerTargetId`, `witchSaveTargetId`, `witchPoisonTargetId`, `voteVoterId`, `voteTargetId`)。
   - 解決以往因為 `renderAll()` 重新渲染畫面而導致使用者尚未送出的下拉選單選擇被清空的 Bug。
   - 新增 `clearMobileDraft(scope)`，在遊戲重置、夜晚結束或投票完成時精準清理暫存。

3. **捨棄 `<select>` 下拉選單，全面導入 Target Cards（目標選擇卡片）**
   - **問題背景**：行動裝置（iOS/Android）瀏覽器對於原生 `<select>` 標籤在 DOM 頻繁重繪時的焦點與彈窗處理極不穩定，經常導致「點擊無法展開」或「選擇後直接卡死」的致命災情。
   - **解決方案**：在手機端夜晚行動（狼人、預言家、女巫）與投票放逐介面中，完全移除 `<select>`，改為渲染由 `<button>` 構成的雙欄目標卡片網格（Target Cards Grid）。
   - **互動反饋**：點擊卡片即寫入 `mobileDraft` 並重繪，選中目標呈現亮眼金黃色邊框、暖色漸層底色與確認勾勾（`✓`），提供極佳的觸控體驗。

4. **實作強健直接事件綁定 `bindMobileDirectActions()`**
   - **問題背景**：過往僅依賴頂層容器 `mobileGameArea` 的事件委託（Event Delegation），在某些特殊階段（例如天亮轉入投票階段、或重新開始遊戲時），部分 CTA 按鈕因為 DOM 重建時序問題出現「點擊無反應」的情況。
   - **解決方案**：在每次 `renderAll()` 執行尾端，呼叫 `bindMobileDirectActions()`，為所有帶有 `data-mobile-intent` 與 `data-mobile-action` 的按鈕進行安全、去重（`_hasDirectBind` 標記）的直接事件監聽綁定，確保按鈕點擊 100% 觸發。

### 🐛 核心 Bug 修復 (Bug Fixes)

1. **修復「白天開始投票按鈕失效」問題 (P0-1)**
   - **根因**：原先 `renderMobileDayCard` 與 `renderMobileVoteResultCard` 中的按鈕事件委託與中文字串狀態不匹配。
   - **修復**：改為綁定 `data-mobile-intent="NEXT_PHASE"` 並由直接事件綁定確保觸發，現可無縫轉入投票與下一階段。

2. **修復「女巫毒藥與狼人選人下拉選單觸控卡死」問題 (P0-2)**
   - **根因**：在手機端重繪時，原生 `<select>` 彈出選單與 DOM 更新發生衝突，導致瀏覽器觸控處理卡死。
   - **修復**：由 Target Cards 取代後，完全消除原生下拉選單衝突，測試 100% 流暢。

3. **修復「結算投票與重置遊戲狀態不一致」問題**
   - **修復**：更新 `resetGame()` 邏輯，在重置時呼叫 `clearMobileDraft("all")`；在 `submitVote()` 中將 DOM 查詢改為直接接收參數並透過 `getPlayerById` 嚴格驗證。

4. **修復 DEV_MODE 自動測試助手狀態遺漏問題**
   - **修復**：在 `devRandomWolfKillAndGoDay()` 與 `devRandomWitchPoison()` 中，自動同步更新 `mobileDraft`，確保後台模擬測試與手機 UI 狀態完全一致。

### 🎨 視覺與樣式優化 (UI/UX Improvement)

- 新增 `.target-card-grid`, `.target-card-btn`, `.target-card-btn.selected` 等 CSS 樣式，採用 Glassmorphism 霧面質感與順滑微動畫。
- 新增 `.mobile-vote-status` 已投／未投狀態膠囊標籤，即時反饋當前投票進度。
- 新增 `.mobile-debug-overlay`（透過 `?mobileDebug=true` 開啟），在畫面上方即時顯示內部 Phase、Step 與 Draft 狀態，大幅提升開發與除錯效率。

---

## [v0.0.10.1] 及以前歷史版本回顧

- **v0.0.10.1**：修順手機版主持夜晚流程，新增 Host 夜晚分步進度列。
- **v0.0.10**：引入「上帝視角／玩家私密視角」過濾機制與工程診斷面板。
- **v0.0.8**：落實女巫解藥與毒藥「不可同夜雙用」標準規則。
- **v0.0.7**：新增女巫毒藥功能與解藥自救限制（首夜可自救，第二夜起禁止）。
- **v0.0.6**：新增預言家查驗流程與私密結果顯示。
- **v0.0.1 ~ v0.0.5**：建立基礎 6~10 人局玩家管理、狼人殺夜晚與投票放逐流程。
