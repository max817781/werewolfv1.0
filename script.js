// 狼人殺網頁主持器 v0.0.11.3 Public Display Prototype
// 目標：新增 view=display 公開展示面板與 getPublicDisplayState 資料過濾邊界，為直播、看板與未來 OBS 投影奠定情報隱私基礎。

const urlParams = new URLSearchParams(window.location.search);
const DEV_MODE = urlParams.get("dev") === "true";
const MOBILE_DEBUG = urlParams.get("mobileDebug") === "true";
const VIEW_MODE = urlParams.get("view") || "host";

const PHASES = {
  WAITING: "waiting",
  ROLE_REVEAL: "role_reveal",
  NIGHT: "night",
  DAY_DISCUSSION: "day_discussion",
  VOTE: "vote",
  VOTE_RESULT: "vote_result",
  GAME_OVER: "game_over"
};

const PHASE_LABELS = {
  [PHASES.WAITING]: "等待玩家",
  [PHASES.ROLE_REVEAL]: "查看身分",
  [PHASES.NIGHT]: "夜晚",
  [PHASES.DAY_DISCUSSION]: "白天討論",
  [PHASES.VOTE]: "投票",
  [PHASES.VOTE_RESULT]: "投票結果",
  [PHASES.GAME_OVER]: "遊戲結束"
};

const PHASE_DESCRIPTIONS = {
  [PHASES.WAITING]: "請新增 6～10 位玩家後開始遊戲。",
  [PHASES.ROLE_REVEAL]: "身分已分配完成，請確認角色。",
  [PHASES.NIGHT]: "夜晚階段。請在夜晚行動面板處理狼人擊殺、預言家查驗與女巫藥水。",
  [PHASES.DAY_DISCUSSION]: "白天討論階段。系統會公布昨晚死亡結果，玩家可以開始討論。正式版白天語音會交給 Discord。",
  [PHASES.VOTE]: "投票階段。請使用投票面板，模擬所有存活玩家依序投票。",
  [PHASES.VOTE_RESULT]: "投票結果階段。請確認放逐結果，若尚未分出勝負，可進入下一夜。",
  [PHASES.GAME_OVER]: "遊戲結束。請查看勝利陣營、身分與死亡紀錄。"
};

const PHASE_ORDER = [
  PHASES.ROLE_REVEAL,
  PHASES.NIGHT,
  PHASES.DAY_DISCUSSION,
  PHASES.VOTE,
  PHASES.VOTE_RESULT,
  PHASES.GAME_OVER
];

// v0.0.9.1 新增：夜晚分步主持流程。
// 正式主持順序為：狼人 → 預言家 → 女巫 → 天亮。
const NIGHT_STEPS = {
  WOLF: "wolf",
  SEER: "seer",
  WITCH: "witch",
  READY: "ready"
};

const NIGHT_STEP_ORDER = [
  NIGHT_STEPS.WOLF,
  NIGHT_STEPS.SEER,
  NIGHT_STEPS.WITCH,
  NIGHT_STEPS.READY
];

const NIGHT_STEP_LABELS = {
  [NIGHT_STEPS.WOLF]: "狼人行動",
  [NIGHT_STEPS.SEER]: "預言家行動",
  [NIGHT_STEPS.WITCH]: "女巫行動",
  [NIGHT_STEPS.READY]: "夜晚完成"
};

// v0.0.8 新增：標準局配置表。
// 未來若要擴充人數、加入守衛/獵人或改房規，優先從這裡調整，避免把角色配置寫散在各函式中。
const ROLE_CONFIG = {
  6: {
    label: "6 人標準局",
    wolves: 2,
    seers: 1,
    witches: 1,
    villagers: 2,
    winCondition: "basic_city"
  },
  8: {
    label: "8 人標準局",
    wolves: 2,
    seers: 1,
    witches: 1,
    villagers: 4,
    winCondition: "basic_city"
  },
  10: {
    label: "10 人標準局",
    wolves: 3,
    seers: 1,
    witches: 1,
    villagers: 5,
    winCondition: "basic_city"
  }
};

const SUPPORTED_PLAYER_COUNTS = Object.keys(ROLE_CONFIG).map(Number);

const gameState = {
  phase: PHASES.WAITING,
  dayNumber: 0,
  started: false,
  message: "",
  messageType: "info",
  players: [],
  votes: {},
  lastVoteResult: null,
  winner: null,
  deathLog: [],
  witchState: {
    hasAntidote: true,
    hasPoison: true
  },
  nightActions: {
    nightStep: NIGHT_STEPS.WOLF,
    wolfTargetId: null,
    wolfSkipped: false,
    seerTargetId: null,
    seerCheckLocked: false,
    seerSkipped: false,
    witchSaveTargetId: null,
    witchPoisonTargetId: null,
    witchActionLocked: false,
    witchSkipped: false
  },
  lastNightResult: null,
  lastSeerResult: null
};

let nextPlayerId = 1;
let lastConsistencyReport = { status: "ok", errors: [], warnings: [] };
// v0.0.9.4：DEV_MODE 視角模擬器目前選取的視角。
// "__god__" 代表未清洗的上帝視角；玩家 id 代表使用 getSanitizedState(playerId) 後的玩家視角。
let devStateViewPlayerId = "__god__";

// v0.0.9.5：模擬當前客戶端的身分。
// 未來多人連線時，這會由登入 / 加入房間的 session 決定。
let localClient = {
  isHost: true,
  playerId: null
};

// v0.0.6.2 新增：夜晚行動下拉選單的暫選值。
// 原因：renderAll() 會重繪夜晚行動面板；如果使用者只選了下拉選單但尚未按確認，
// 該值還沒寫入 gameState，重繪後就會看起來像被清空。
// 這兩個變數只用來保留 UI 暫選，不代表正式行動已確認。
let wolfKillDraftTargetId = "";
let seerCheckDraftTargetId = "";
// v0.0.7 新增：女巫行動下拉選單暫選值。
// 只保存 UI 暫選，不代表女巫已確認行動。
let witchSaveDraftTargetId = "";
let witchPoisonDraftTargetId = "";

const mobileDraft = {
  wolfTargetId: "",
  seerTargetId: "",
  witchSaveTargetId: "",
  witchPoisonTargetId: "",
  voteVoterId: "",
  voteTargetId: ""
};

// v0.0.11.3.1 新增：Stream-safe 直播安全遮罩狀態與開關
let isSecretRevealed = false;

function toggleSecretReveal() {
  isSecretRevealed = !isSecretRevealed;
  renderAll();
}

function clearMobileDraft(scope = "all") {
  if (scope === "all" || scope === "night") {
    mobileDraft.wolfTargetId = "";
    mobileDraft.seerTargetId = "";
    mobileDraft.witchSaveTargetId = "";
    mobileDraft.witchPoisonTargetId = "";
  }
  if (scope === "all" || scope === "vote") {
    mobileDraft.voteVoterId = "";
    mobileDraft.voteTargetId = "";
  }
}

// 取得畫面元素
const playerNameInput = document.querySelector("#playerNameInput");
const addPlayerButton = document.querySelector("#addPlayerButton");
const startGameButton = document.querySelector("#startGameButton");
const nextPhaseButton = document.querySelector("#nextPhaseButton");
const resetGameButton = document.querySelector("#resetGameButton");
const fillTestPlayersButton = document.querySelector("#fillTestPlayersButton");

const playerList = document.querySelector("#playerList");
const playerCountBadge = document.querySelector("#playerCountBadge");
const messageBox = document.querySelector("#messageBox");
const resultArea = document.querySelector("#resultArea");
const phaseBadge = document.querySelector("#phaseBadge");
const dayNumberText = document.querySelector("#dayNumberText");
const phaseDescription = document.querySelector("#phaseDescription");
const hostGuideBadge = document.querySelector("#hostGuideBadge");
const hostGuideArea = document.querySelector("#hostGuideArea");

const hostPanelArea = document.querySelector("#hostPanelArea");
const votePanelArea = document.querySelector("#votePanelArea");
const voteProgressBadge = document.querySelector("#voteProgressBadge");
const voteResultArea = document.querySelector("#voteResultArea");
const deathLogArea = document.querySelector("#deathLogArea");
const deathLogBadge = document.querySelector("#deathLogBadge");
const nightActionBadge = document.querySelector("#nightActionBadge");
const nightActionArea = document.querySelector("#nightActionArea");
const morningAnnouncementBadge = document.querySelector("#morningAnnouncementBadge");
const morningAnnouncementArea = document.querySelector("#morningAnnouncementArea");
const devModeSection = document.querySelector("#devModeSection");
const devPanelArea = document.querySelector("#devPanelArea");
const mobileGameArea = document.querySelector("#mobileGameArea");
const mobileGameShell = document.querySelector("#mobileGameShell");

const addPlayerPanel = playerNameInput ? playerNameInput.closest(".panel") : null;
const controlsPanel = startGameButton ? startGameButton.closest(".panel") : null;
const hostGuidePanel = hostGuideArea ? hostGuideArea.closest(".panel") : null;
const hostPanel = hostPanelArea ? hostPanelArea.closest(".panel") : null;


function getRenderState() {
  if (localClient.isHost) {
    return gameState;
  }

  return getSanitizedState(localClient.playerId);
}

function getPlayerByIdFromState(state, playerId) {
  return state.players.find((player) => player.id === playerId) || null;
}

function getAlivePlayersFromState(state) {
  return state.players.filter((player) => player.alive);
}

function getVoteProgressFromState(state) {
  const alivePlayers = getAlivePlayersFromState(state);
  const votedCount = Object.keys(state.votes || {}).length;

  return {
    totalCount: alivePlayers.length,
    votedCount
  };
}

function getVotersFromState(state) {
  return getAlivePlayersFromState(state);
}

function getVoteTargetsFromState(state, voterId) {
  return getAlivePlayersFromState(state).filter((player) => player.id !== voterId);
}

function getViewerPlayerFromState(state) {
  if (!localClient.playerId) {
    return null;
  }

  return getPlayerByIdFromState(state, localClient.playerId);
}

function setLocalClient(nextClient) {
  localClient = {
    isHost: Boolean(nextClient.isHost),
    playerId: nextClient.playerId || null
  };

  renderAll();
}

function getLocalClientLabel() {
  if (localClient.isHost && localClient.playerId) {
    const player = getPlayerById(localClient.playerId);
    return player ? `玩家兼主持人：${player.id} ${player.name}` : "玩家兼主持人";
  }

  if (localClient.isHost) {
    return "純主持人";
  }

  const player = getPlayerById(localClient.playerId);
  return player ? `純玩家：${player.id} ${player.name}` : "純玩家";
}

function renderLocalClientOptionsHtml() {
  const hostSelected = localClient.isHost && !localClient.playerId ? "selected" : "";
  const hostPlayerOptions = gameState.players
    .map((player) => {
      const selected = localClient.isHost && localClient.playerId === player.id ? "selected" : "";
      const roleText = player.role || "未分配";
      return `<option value="host:${escapeHtml(player.id)}" ${selected}>玩家兼主持人：${escapeHtml(player.id)} ${escapeHtml(player.name)} - ${escapeHtml(roleText)}</option>`;
    })
    .join("");
  const playerOptions = gameState.players
    .map((player) => {
      const selected = !localClient.isHost && localClient.playerId === player.id ? "selected" : "";
      const roleText = player.role || "未分配";
      return `<option value="player:${escapeHtml(player.id)}" ${selected}>純玩家：${escapeHtml(player.id)} ${escapeHtml(player.name)} - ${escapeHtml(roleText)}</option>`;
    })
    .join("");

  return `
    <option value="host" ${hostSelected}>純主持人 Host</option>
    ${hostPlayerOptions}
    ${playerOptions}
  `;
}

function applyLocalClientFromSelectValue(value) {
  if (value === "host") {
    setLocalClient({
      isHost: true,
      playerId: null
    });
    return;
  }

  const [mode, playerId] = value.split(":");

  if (mode === "host" && playerId) {
    setLocalClient({
      isHost: true,
      playerId
    });
    return;
  }

  if (mode === "player" && playerId) {
    setLocalClient({
      isHost: false,
      playerId
    });
    return;
  }

  setLocalClient({
    isHost: true,
    playerId: null
  });
}

function setPanelVisibility(panel, visible) {
  if (!panel) {
    return;
  }

  panel.hidden = !visible;
}

function renderClientShell(state) {
  document.body.dataset.clientMode = localClient.isHost ? "host" : "player";
  document.body.dataset.devMode = DEV_MODE ? "true" : "false";

  setPanelVisibility(addPlayerPanel, localClient.isHost);
  setPanelVisibility(controlsPanel, localClient.isHost);
  setPanelVisibility(hostGuidePanel, localClient.isHost);
  setPanelVisibility(hostPanel, localClient.isHost);

  if (!localClient.isHost) {
    hostGuideBadge.textContent = "玩家視角";
    hostGuideBadge.className = "badge muted";
    hostGuideArea.className = "host-guide-area empty";
    hostGuideArea.textContent = "玩家視角不顯示主持人提示。";

    hostPanelArea.className = "host-panel-area empty";
    hostPanelArea.textContent = "玩家視角不顯示主持 / 測試操作面板。";
  }
}


// 依玩家人數取得角色池
function getRolesByPlayerCount(count) {
  const config = ROLE_CONFIG[count];

  if (!config) {
    return null;
  }

  return [
    ...Array(config.wolves).fill("狼人"),
    ...Array(config.seers).fill("預言家"),
    ...Array(config.witches).fill("女巫"),
    ...Array(config.villagers).fill("平民")
  ];
}

// 依玩家人數取得標準局配置
function getRoleConfigByPlayerCount(count) {
  return ROLE_CONFIG[count] || null;
}

// 取得支援人數顯示文字
function getSupportedPlayerCountsText() {
  return SUPPORTED_PLAYER_COUNTS.join(" / ");
}

// 根據角色取得陣營

function getTeamByRole(role) {
  if (role === "狼人") {
    return "wolf";
  }

  return "good";
}

// v0.0.9.4：多人版前置核心函式——狀態清洗 / 視角過濾。
// 目前單機版 renderAll() 仍維持上帝視角；這個函式先供 DEV_MODE 視角模擬器與未來伺服器廣播使用。
// 原則：完整 gameState 永遠只留在伺服器 / 主持端，玩家終端機只拿到自己有權限看的資料。
function deepCopyState(state) {
  return JSON.parse(JSON.stringify(state));
}

function getSanitizedState(playerId) {
  const sanitizedState = deepCopyState(gameState);
  const viewer = gameState.players.find((player) => player.id === playerId) || null;
  const isGameOver = gameState.phase === PHASES.GAME_OVER;
  const isViewerWolf = Boolean(viewer && viewer.role === "狼人");
  const isViewerSeer = Boolean(viewer && viewer.role === "預言家");
  const isViewerWitch = Boolean(viewer && viewer.role === "女巫");

  sanitizedState.players = gameState.players.map((player) => {
    const canSeeRole = isGameOver
      || player.id === playerId
      || (isViewerWolf && player.role === "狼人");

    return {
      id: player.id,
      name: player.name,
      alive: player.alive,
      role: canSeeRole ? player.role : null,
      team: canSeeRole ? player.team : null
    };
  });

  if (!isViewerWitch) {
    sanitizedState.witchState = {
      hasAntidote: false,
      hasPoison: false
    };
  }

  if (sanitizedState.nightActions) {
    if (!isViewerWolf) {
      sanitizedState.nightActions.wolfTargetId = null;
    }

    if (!isViewerSeer) {
      sanitizedState.nightActions.seerTargetId = null;
    }

    if (!isViewerWitch) {
      sanitizedState.nightActions.witchSaveTargetId = null;
      sanitizedState.nightActions.witchPoisonTargetId = null;
    }
  }

  if (!isViewerSeer) {
    sanitizedState.lastSeerResult = null;
  }

  // lastNightResult 不是公開全域資訊。它在完整 gameState 內含死因、救人、用毒等主持端細節。
  // 玩家視角只保留白天公告需要的公開死亡名單，避免 F12 看見女巫救人或死亡原因。
  if (sanitizedState.lastNightResult) {
    const publicDeaths = Array.isArray(gameState.lastNightResult.deaths)
      ? gameState.lastNightResult.deaths.map((death) => ({
          playerId: death.playerId,
          playerName: death.playerName
        }))
      : [];

    sanitizedState.lastNightResult = {
      dayNumber: gameState.lastNightResult.dayNumber,
      deaths: publicDeaths
    };
  }

  return sanitizedState;
}

// 洗牌函式：使用 Fisher-Yates shuffle
// 會回傳新陣列，不直接改動原本的陣列。
function shuffleArray(array) {
  const newArray = [...array];

  for (let i = newArray.length - 1; i > 0; i -= 1) {
    const randomIndex = Math.floor(Math.random() * (i + 1));
    [newArray[i], newArray[randomIndex]] = [newArray[randomIndex], newArray[i]];
  }

  return newArray;
}

// 新增玩家
function addPlayer() {
  if (gameState.started) {
    setMessage("遊戲已開始，請先重新開始再修改玩家。", "error");
    renderMessage();
    return;
  }

  const name = playerNameInput.value.trim();

  if (!name) {
    setMessage("請先輸入玩家名稱。", "error");
    renderMessage();
    return;
  }

  if (gameState.players.length >= 10) {
    setMessage("目前版本最多支援 10 位玩家。", "error");
    renderMessage();
    return;
  }

  gameState.players.push({
    id: `p${nextPlayerId}`,
    name,
    role: null,
    team: null,
    alive: true
  });

  nextPlayerId += 1;
  playerNameInput.value = "";
  clearResults();
  setMessage("玩家已新增。");
  renderAll();
}

// 刪除玩家
function removePlayer(playerId) {
  if (gameState.started) {
    setMessage("遊戲已開始，不能刪除玩家。", "error");
    renderMessage();
    return;
  }

  const index = gameState.players.findIndex((player) => player.id === playerId);

  if (index !== -1) {
    gameState.players.splice(index, 1);
    clearResults();
    setMessage("玩家已刪除，身分結果已清空。");
    renderAll();
  }
}

// 開始遊戲：檢查人數、洗牌、分配角色，並進入 role_reveal 階段。
function startGame() {
  if (gameState.started) {
    setMessage("遊戲已經開始。", "error");
    renderMessage();
    return;
  }

  const count = gameState.players.length;

  if (count < 6) {
    setMessage(`目前支援標準 ${getSupportedPlayerCountsText()} 人局。請新增支援人數後開始遊戲。`, "error");
    renderMessage();
    return;
  }

  if (count > 10) {
    setMessage("目前版本最多支援 10 位玩家。", "error");
    renderMessage();
    return;
  }

  const roles = getRolesByPlayerCount(count);

  if (!roles) {
    setMessage(`目前只支援標準 ${getSupportedPlayerCountsText()} 人局。`, "error");
    renderMessage();
    return;
  }

  assignRoles(roles);
  gameState.started = true;
  gameState.votes = {};
  gameState.lastVoteResult = null;
  gameState.winner = null;
  gameState.deathLog = [];
  resetWitchState();
  clearNightActions({ silent: true });
  gameState.lastNightResult = null;
  gameState.lastSeerResult = null;
  setPhase(PHASES.ROLE_REVEAL);
  gameState.dayNumber = 0;
  setMessage("身分已分配完成，請確認角色。");
  renderAll();
}

// v0.0.7 新增：重置女巫藥水狀態
function resetWitchState() {
  gameState.witchState = {
    hasAntidote: true,
    hasPoison: true
  };
}

// 分配角色與陣營
function assignRoles(roles) {
  const shuffledRoles = shuffleArray(roles);

  gameState.players.forEach((player, index) => {
    const role = shuffledRoles[index];

    player.role = role;
    player.team = getTeamByRole(role);
    player.alive = true;
  });
}

// 進入下一階段
function goToNextPhase() {
  if (!gameState.started || gameState.phase === PHASES.WAITING) {
    setMessage("遊戲尚未開始，不能進入下一階段。", "error");
    renderMessage();
    return;
  }

  if (gameState.phase === PHASES.GAME_OVER) {
    setMessage("遊戲已結束，請重新開始。", "error");
    renderMessage();
    return;
  }

  if (gameState.phase === PHASES.NIGHT) {
    if (getNightStep() !== NIGHT_STEPS.READY) {
      setMessage("夜晚流程尚未完成。請依序完成狼人、預言家、女巫行動後，再進入白天。", "error");
      renderAll();
      return;
    }

    const resolved = resolveNightActions({ silent: true });

    if (!resolved) {
      setMessage("夜晚結算被阻擋：目前夜晚行動存在違規狀態，請留在夜晚處理後再進入白天。", "error");
      renderAll();
      return;
    }

    if (gameState.winner) {
      setPhase(PHASES.GAME_OVER);
      setMessage(getWinnerTitle(gameState.winner), gameState.winner === "draw" ? "info" : "success");
      renderAll();
      return;
    }

    setPhase(PHASES.DAY_DISCUSSION);
    setMessage(getLastNightMessage());
    renderAll();
    return;
  }

  if (gameState.phase === PHASES.VOTE) {
    setMessage("投票階段請使用投票面板結算投票。", "error");
    renderMessage();
    return;
  }

  if (gameState.phase === PHASES.VOTE_RESULT) {
    if (gameState.winner) {
      setPhase(PHASES.GAME_OVER);
      setMessage(getWinnerTitle(gameState.winner), gameState.winner === "draw" ? "info" : "success");
      renderAll();
      return;
    }

    gameState.dayNumber += 1;
    resetVotes();
    clearNightActions({ silent: true });
    gameState.lastSeerResult = null;
    setPhase(PHASES.NIGHT);
    setMessage(`第 ${gameState.dayNumber} 天夜晚開始。`);
    renderAll();
    return;
  }

  const currentIndex = PHASE_ORDER.indexOf(gameState.phase);
  const nextPhase = PHASE_ORDER[currentIndex + 1];

  if (!nextPhase) {
    setMessage("沒有下一個階段。", "error");
    renderMessage();
    return;
  }

  setPhase(nextPhase);

  if (nextPhase === PHASES.NIGHT) {
    if (gameState.dayNumber === 0) {
      gameState.dayNumber = 1;
    }

    clearNightActions({ silent: true });
    gameState.lastSeerResult = null;
  }

  if (nextPhase === PHASES.VOTE) {
    resetVotes();
    gameState.lastVoteResult = null;
  }

  setMessage(`已進入：${PHASE_LABELS[nextPhase]}。`);
  renderAll();
}

// 設定階段
function setPhase(nextPhase) {
  gameState.phase = nextPhase;
  document.body.dataset.phase = nextPhase;

  // v0.0.9.3 修正：每次進入夜晚時，跳過狀態必須回到乾淨狀態。
  // 這裡只重置 skipped flags，不改變夜晚正式行動內容；正式行動仍由 clearNightActions() 管理。
  if (nextPhase === PHASES.NIGHT) {
    resetNightSkipFlags();
  }
}

// v0.0.9.3：重置夜晚跳過旗標
function resetNightSkipFlags() {
  if (!gameState.nightActions) {
    return;
  }

  gameState.nightActions.wolfSkipped = false;
  gameState.nightActions.seerSkipped = false;
  gameState.nightActions.witchSkipped = false;
}

// 重新開始：清空所有資料
function resetGame() {
  gameState.phase = PHASES.WAITING;
  gameState.dayNumber = 0;
  gameState.started = false;
  gameState.message = "";
  gameState.messageType = "info";
  gameState.players.length = 0;
  gameState.votes = {};
  gameState.lastVoteResult = null;
  gameState.winner = null;
  gameState.deathLog = [];
  resetWitchState();
  clearNightActions({ silent: true });
  gameState.lastNightResult = null;
  gameState.lastSeerResult = null;

  nextPlayerId = 1;
  wolfKillDraftTargetId = "";
  seerCheckDraftTargetId = "";
  witchSaveDraftTargetId = "";
  witchPoisonDraftTargetId = "";
  clearMobileDraft("all");
  playerNameInput.value = "";

  setPhase(PHASES.WAITING);
  renderAll();
}

// 快速填入 6 人測試玩家，方便一個人測
function fillTestPlayers() {
  fillTestPlayersByCount(6);
}

// 依指定人數建立測試玩家
function fillTestPlayersByCount(count) {
  if (gameState.started) {
    setMessage("遊戲已開始，請先重新開始再修改玩家。", "error");
    renderMessage();
    return;
  }

  if (!getRoleConfigByPlayerCount(count)) {
    setMessage(`目前測試局只支援標準 ${getSupportedPlayerCountsText()} 人局。`, "error");
    renderMessage();
    return;
  }

  const testNames = [
    "小草",
    "玩家A",
    "玩家B",
    "玩家C",
    "玩家D",
    "玩家E",
    "玩家F",
    "玩家G",
    "玩家H",
    "玩家I"
  ];

  gameState.players.length = 0;
  nextPlayerId = 1;

  testNames.slice(0, count).forEach((name) => {
    gameState.players.push({
      id: `p${nextPlayerId}`,
      name,
      role: null,
      team: null,
      alive: true
    });

    nextPlayerId += 1;
  });

  clearResults();
  setMessage(`已建立 ${count} 人測試局，可以直接按開始遊戲。`);
  renderAll();
}

// 清空分配結果
function clearResults() {
  gameState.players.forEach((player) => {
    player.role = null;
    player.team = null;
    player.alive = true;
  });

  gameState.votes = {};
  gameState.lastVoteResult = null;
  gameState.winner = null;
  gameState.deathLog = [];
  resetWitchState();
  clearNightActions({ silent: true });
  gameState.lastNightResult = null;
  gameState.lastSeerResult = null;
}

// 取得存活玩家
function getAlivePlayers() {
  return gameState.players.filter((player) => player.alive);
}

// 根據 playerId 取得玩家
function getPlayerById(playerId) {
  return gameState.players.find((player) => player.id === playerId) || null;
}

// 取得可投票者
function getVoters() {
  return getAlivePlayers();
}

// 取得某位投票者可投的目標
function getVoteTargets(voterId) {
  return getAlivePlayers().filter((player) => player.id !== voterId);
}

// 隨機取得陣列中的一個項目
function getRandomItem(array) {
  if (!array.length) {
    return null;
  }

  const randomIndex = Math.floor(Math.random() * array.length);
  return array[randomIndex];
}

// 隨機補完剩下未投票者的票
function autoFillRemainingVotes() {
  if (gameState.phase !== PHASES.VOTE) {
    setMessage("目前不是投票階段，不能隨機補票。", "error");
    renderMessage();
    return;
  }

  const alivePlayers = getAlivePlayers();

  if (alivePlayers.length <= 1) {
    setMessage("目前存活玩家不足，無法隨機補票。", "error");
    renderMessage();
    return;
  }

  const remainingVoters = alivePlayers.filter((player) => {
    return !gameState.votes[player.id];
  });

  if (remainingVoters.length === 0) {
    setMessage("所有存活玩家都已經投票，不需要補票。", "error");
    renderMessage();
    return;
  }

  let filledCount = 0;

  remainingVoters.forEach((voter) => {
    const possibleTargets = getVoteTargets(voter.id);
    const randomTarget = getRandomItem(possibleTargets);

    if (randomTarget) {
      gameState.votes[voter.id] = randomTarget.id;
      filledCount += 1;
    }
  });

  setMessage(`已隨機補完 ${filledCount} 票。你可以直接按「結算投票」。`);
  renderAll();
}

// 取得投票進度
function getVoteProgress() {
  const alivePlayers = getAlivePlayers();
  const votedCount = Object.keys(gameState.votes).length;

  return {
    votedCount,
    totalCount: alivePlayers.length
  };
}

// 送出投票
function submitVote(voterId, targetId) {
  if (gameState.phase !== PHASES.VOTE) {
    setMessage("目前不是投票階段。", "error");
    renderMessage();
    return;
  }

  const voter = getPlayerById(voterId);
  const target = getPlayerById(targetId);

  if (!voter) {
    setMessage("請選擇投票者。", "error");
    renderMessage();
    return;
  }

  if (!target) {
    setMessage("請選擇要投給誰。", "error");
    renderMessage();
    return;
  }

  if (!voter.alive) {
    setMessage("死亡玩家不能投票。", "error");
    renderMessage();
    return;
  }

  if (!target.alive) {
    setMessage("不能投給死亡玩家。", "error");
    renderMessage();
    return;
  }

  if (voter.id === target.id) {
    setMessage("不能投給自己。", "error");
    renderMessage();
    return;
  }

  if (gameState.votes[voter.id]) {
    setMessage("這位玩家已經投過票。", "error");
    renderMessage();
    return;
  }

  gameState.votes[voter.id] = target.id;
  setMessage(`${voter.name} 已投票給 ${target.name}。`);
  renderAll();
}

// 重置本輪投票
function resetVotes() {
  gameState.votes = {};
}

// 移除因死亡 / 復活造成的無效投票
function pruneInvalidVotes() {
  const aliveIds = new Set(getAlivePlayers().map((player) => player.id));

  Object.entries(gameState.votes).forEach(([voterId, targetId]) => {
    const voterAlive = aliveIds.has(voterId);
    const targetAlive = aliveIds.has(targetId);
    const isSelfVote = voterId === targetId;

    if (!voterAlive || !targetAlive || isSelfVote) {
      delete gameState.votes[voterId];
    }
  });
}

// 計算投票
function countVotes() {
  const voteCounts = {};

  Object.values(gameState.votes).forEach((targetId) => {
    if (!voteCounts[targetId]) {
      voteCounts[targetId] = 0;
    }

    voteCounts[targetId] += 1;
  });

  return voteCounts;
}

// 結算投票
function resolveVote() {
  if (gameState.phase !== PHASES.VOTE) {
    setMessage("目前不是投票階段。", "error");
    renderMessage();
    return;
  }

  const alivePlayers = getAlivePlayers();
  const progress = getVoteProgress();

  if (progress.votedCount < progress.totalCount) {
    setMessage("還有玩家尚未投票，不能結算。", "error");
    renderMessage();
    return;
  }

  const voteCounts = countVotes();
  const countEntries = Object.entries(voteCounts);

  if (countEntries.length === 0) {
    gameState.lastVoteResult = {
      exiledPlayerId: null,
      exiledPlayerName: null,
      voteCounts,
      isTie: true
    };

    setPhase(PHASES.VOTE_RESULT);
    setMessage("沒有有效票數，本輪無人出局。");
    renderAll();
    return;
  }

  const highestVoteCount = Math.max(...countEntries.map((entry) => entry[1]));
  const topTargets = countEntries
    .filter((entry) => entry[1] === highestVoteCount)
    .map((entry) => entry[0]);

  if (topTargets.length > 1) {
    gameState.lastVoteResult = {
      exiledPlayerId: null,
      exiledPlayerName: null,
      voteCounts,
      isTie: true
    };

    setPhase(PHASES.VOTE_RESULT);
    setMessage("平票，本輪無人出局。你可以從投票結果進入下一夜。");
    renderAll();
    return;
  }

  const exiledPlayerId = topTargets[0];
  const exiledPlayer = getPlayerById(exiledPlayerId);

  if (!exiledPlayer) {
    setMessage("投票結果異常，找不到被放逐玩家。", "error");
    renderMessage();
    return;
  }

  gameState.lastVoteResult = {
    exiledPlayerId: exiledPlayer.id,
    exiledPlayerName: exiledPlayer.name,
    voteCounts,
    isTie: false
  };

  markPlayerDead(exiledPlayer.id, "vote", {
    moveToGameOverOnWin: false,
    silent: true
  });

  gameState.winner = evaluateWinCondition();
  setPhase(PHASES.VOTE_RESULT);

  if (gameState.winner) {
    setMessage(`${escapeHtml(exiledPlayer.name)} 被放逐。${getWinnerTitle(gameState.winner)}`, gameState.winner === "draw" ? "info" : "success");
  } else {
    setMessage(`${exiledPlayer.name} 被放逐。尚未分出勝負，可進入下一夜。`);
  }

  renderAll();
}

// 手動標記死亡
function handleManualDeath(playerId) {
  markPlayerDead(playerId, "manual", {
    moveToGameOverOnWin: true,
    silent: false
  });
}

// 標記玩家死亡
function markPlayerDead(playerId, reason, options = {}) {
  const moveToGameOverOnWin = options.moveToGameOverOnWin !== false;
  const silent = options.silent === true;
  const player = getPlayerById(playerId);

  if (!gameState.started) {
    setMessage("遊戲尚未開始。", "error");
    renderMessage();
    return;
  }

  if (!player) {
    setMessage("找不到玩家。", "error");
    renderMessage();
    return;
  }

  if (!player.alive) {
    setMessage(`${player.name} 已經是死亡狀態。`, "error");
    renderMessage();
    return;
  }

  player.alive = false;
  addDeathLog(player, reason);
  pruneInvalidVotes();

  const winner = evaluateWinCondition();
  gameState.winner = winner;

  if (winner && moveToGameOverOnWin) {
    setPhase(PHASES.GAME_OVER);
  }

  if (!silent) {
    if (winner) {
      setMessage(`${escapeHtml(player.name)} 已死亡。${getWinnerTitle(winner)}`, winner === "draw" ? "info" : "success");
    } else {
      setMessage(`${player.name} 已被標記為死亡。`);
    }

    renderAll();
  }
}

// 復活玩家
function revivePlayer(playerId) {
  const player = getPlayerById(playerId);

  if (!gameState.started) {
    setMessage("遊戲尚未開始。", "error");
    renderMessage();
    return;
  }

  if (!player) {
    setMessage("找不到玩家。", "error");
    renderMessage();
    return;
  }

  if (player.alive) {
    setMessage(`${player.name} 已經是存活狀態。`, "error");
    renderMessage();
    return;
  }

  player.alive = true;
  pruneInvalidVotes();

  const winner = evaluateWinCondition();
  gameState.winner = winner;

  if (!winner && gameState.phase === PHASES.GAME_OVER) {
    setPhase(PHASES.DAY_DISCUSSION);
    setMessage(`${player.name} 已復活。勝負條件解除，暫時回到白天討論。`);
  } else if (winner) {
    setMessage(`${escapeHtml(player.name)} 已復活，但目前仍是 ${getWinnerTitle(winner)} 狀態。`, winner === "draw" ? "info" : "success");
  } else {
    setMessage(`${player.name} 已復活。`);
  }

  renderAll();
}

// 新增死亡紀錄
function addDeathLog(player, reason) {
  gameState.deathLog.push({
    dayNumber: gameState.dayNumber,
    phase: gameState.phase,
    playerId: player.id,
    playerName: player.name,
    reason
  });
}

// 評估勝負條件，但不主動切換階段。
function evaluateWinCondition() {
  const aliveWolves = gameState.players.filter((player) => {
    return player.alive && player.team === "wolf";
  });

  const aliveGoods = gameState.players.filter((player) => {
    return player.alive && player.team === "good";
  });

  if (gameState.players.length === 0) {
    return null;
  }

  if (aliveWolves.length === 0 && aliveGoods.length === 0) {
    return "draw";
  }

  if (aliveWolves.length === 0) {
    return "good";
  }

  if (aliveWolves.length >= aliveGoods.length) {
    return "wolf";
  }

  return null;
}

// 取得狼人可擊殺目標：v0.0.5 先限制只能擊殺存活好人
function getWolfKillTargets() {
  return gameState.players.filter((player) => {
    return player.alive && player.team !== "wolf";
  });
}

// 隨機選擇一名狼人擊殺目標，但不結算夜晚。
// 這是夜晚行動面板用的輔助按鈕，不是 DEV_MODE 快轉。
function randomSelectWolfKillTarget() {
  if (isWolfActionLockedByWitch()) {
    setMessage("女巫行動已鎖定，不能再更改狼人擊殺目標。", "error");
    renderMessage();
    return;
  }

  if (gameState.phase !== PHASES.NIGHT) {
    setMessage("目前不是夜晚階段，不能隨機選擇擊殺目標。", "error");
    renderMessage();
    return;
  }

  if (gameState.winner) {
    setMessage("遊戲已分出勝負，不能再選擇擊殺目標。", "error");
    renderMessage();
    return;
  }

  const targets = getWolfKillTargets();

  if (targets.length === 0) {
    setMessage("目前沒有可擊殺的存活好人目標。", "error");
    renderMessage();
    return;
  }

  const randomTarget = getRandomItem(targets);
  gameState.nightActions.wolfTargetId = randomTarget.id;
  gameState.nightActions.wolfSkipped = false;
  wolfKillDraftTargetId = randomTarget.id;
  setMessage(`已隨機選擇狼人擊殺目標：${randomTarget.name}。按「進入下一階段」才會結算死亡。`);
  renderAll();
}

// 設定狼人擊殺目標

// v0.0.9.1：取得目前夜晚步驟
function getNightStep() {
  if (!gameState.nightActions) {
    clearNightActions({ silent: true });
  }

  const step = gameState.nightActions.nightStep;

  if (!NIGHT_STEP_ORDER.includes(step)) {
    gameState.nightActions.nightStep = NIGHT_STEPS.WOLF;
  }

  return gameState.nightActions.nightStep;
}

// v0.0.9.1：設定夜晚步驟
function setNightStep(step) {
  if (!NIGHT_STEP_ORDER.includes(step)) {
    return;
  }

  if (!gameState.nightActions) {
    clearNightActions({ silent: true });
  }

  gameState.nightActions.nightStep = step;
}

// v0.0.9.1：判斷夜晚步驟是否已完成或可略過
function isNightStepCompleted(step) {
  const actions = gameState.nightActions || {};

  if (step === NIGHT_STEPS.WOLF) {
    return Boolean(actions.wolfTargetId) || Boolean(actions.wolfSkipped) || getWolfKillTargets().length === 0;
  }

  if (step === NIGHT_STEPS.SEER) {
    const seer = getSeerPlayer();
    return !seer || !seer.alive || getSeerCheckTargets().length === 0 || Boolean(actions.seerCheckLocked) || Boolean(actions.seerSkipped);
  }

  if (step === NIGHT_STEPS.WITCH) {
    const witch = getWitchPlayer();
    return !witch || !witch.alive || Boolean(actions.witchActionLocked) || Boolean(actions.witchSkipped);
  }

  if (step === NIGHT_STEPS.READY) {
    return true;
  }

  return false;
}

// v0.0.9.1：取得目前夜晚步驟未完成原因
function getNightStepPendingText(step = getNightStep()) {
  if (step === NIGHT_STEPS.WOLF) {
    return "請先完成狼人擊殺目標，或按「跳過本步：狼人不殺」。";
  }

  if (step === NIGHT_STEPS.SEER) {
    return "請先完成預言家查驗，或按「跳過本步：預言家不查」。";
  }

  if (step === NIGHT_STEPS.WITCH) {
    return "請先完成女巫行動。女巫可以選擇不使用藥水並確認，或按「跳過本步：女巫不用藥」。";
  }

  return "";
}

// v0.0.9.2：跳過目前夜晚步驟。
// 跳過不是亂跳，而是寫入明確的「不行動」狀態，再讓主持人手動下一步。
function skipCurrentNightStep() {
  if (gameState.phase !== PHASES.NIGHT) {
    setMessage("目前不是夜晚階段，不能跳過夜晚步驟。", "error");
    renderMessage();
    return;
  }

  if (!gameState.nightActions) {
    clearNightActions({ silent: true });
  }

  const step = getNightStep();

  if (step === NIGHT_STEPS.WOLF) {
    if (isWolfActionLockedByWitch()) {
      setMessage("女巫行動已鎖定，不能再跳過狼人行動。", "error");
      renderMessage();
      return;
    }

    gameState.nightActions.wolfTargetId = null;
    gameState.nightActions.wolfSkipped = true;
    wolfKillDraftTargetId = "";
    setMessage("已跳過狼人行動：今晚狼人不殺。");
    renderAll();
    return;
  }

  if (step === NIGHT_STEPS.SEER) {
    if (gameState.nightActions.seerCheckLocked && !gameState.nightActions.seerSkipped) {
      setMessage("預言家已確認行動，無法跳過", "error");
      renderMessage();
      return;
    }

    gameState.nightActions.seerTargetId = null;
    gameState.nightActions.seerCheckLocked = true;
    gameState.nightActions.seerSkipped = true;
    gameState.lastSeerResult = null;
    seerCheckDraftTargetId = "";
    setMessage("已跳過預言家行動：今晚預言家不查。");
    renderAll();
    return;
  }

  if (step === NIGHT_STEPS.WITCH) {
    if (gameState.nightActions.witchActionLocked && !gameState.nightActions.witchSkipped) {
      setMessage("女巫已確認行動，無法跳過", "error");
      renderMessage();
      return;
    }

    gameState.nightActions.witchSaveTargetId = null;
    gameState.nightActions.witchPoisonTargetId = null;
    gameState.nightActions.witchActionLocked = true;
    gameState.nightActions.witchSkipped = true;
    witchSaveDraftTargetId = "";
    witchPoisonDraftTargetId = "";
    setMessage("已跳過女巫行動：今晚女巫不用藥。");
    renderAll();
    return;
  }

  setMessage("夜晚行動已完成，不需要跳過。");
  renderMessage();
}

// v0.0.9.1：前往下一個夜晚步驟
function goToNextNightStep() {
  if (gameState.phase !== PHASES.NIGHT) {
    setMessage("目前不是夜晚階段，不能切換夜晚步驟。", "error");
    renderMessage();
    return;
  }

  const currentStep = getNightStep();

  if (currentStep === NIGHT_STEPS.READY) {
    setMessage("夜晚行動已完成，請按「進入下一階段」天亮。");
    renderMessage();
    return;
  }

  if (!isNightStepCompleted(currentStep)) {
    setMessage(getNightStepPendingText(currentStep), "error");
    renderMessage();
    return;
  }

  const currentIndex = NIGHT_STEP_ORDER.indexOf(currentStep);
  const nextStep = NIGHT_STEP_ORDER[currentIndex + 1] || NIGHT_STEPS.READY;
  setNightStep(nextStep);

  if (nextStep === NIGHT_STEPS.READY) {
    setMessage("夜晚行動已全部完成，可以按「進入下一階段」天亮。");
  } else {
    setMessage(`已進入：${NIGHT_STEP_LABELS[nextStep]}。`);
  }

  renderAll();
}

// v0.0.9.1：回到上一個夜晚步驟，給主持人修正誤操作用。
// 已鎖定的正式行動仍遵守原本規則，不能因為回上一步就繞過鎖定。
function goToPreviousNightStep() {
  if (gameState.phase !== PHASES.NIGHT) {
    setMessage("目前不是夜晚階段，不能切換夜晚步驟。", "error");
    renderMessage();
    return;
  }

  const currentStep = getNightStep();
  const currentIndex = NIGHT_STEP_ORDER.indexOf(currentStep);

  if (currentIndex <= 0) {
    setMessage("目前已經是夜晚第一步：狼人行動。", "error");
    renderMessage();
    return;
  }

  const previousStep = NIGHT_STEP_ORDER[currentIndex - 1];
  setNightStep(previousStep);
  setMessage(`已回到：${NIGHT_STEP_LABELS[previousStep]}。已鎖定的行動仍不能任意更改。`);
  renderAll();
}


function submitWolfKill(targetId) {
  const targetIdToUse = targetId || mobileDraft.wolfTargetId || wolfKillDraftTargetId;
  if (isWolfActionLockedByWitch()) {
    setMessage("女巫行動已鎖定，不能再更改狼人擊殺目標。", "error");
    renderMessage();
    return;
  }

  if (gameState.phase !== PHASES.NIGHT) {
    setMessage("目前不是夜晚階段。", "error");
    renderMessage();
    return;
  }

  const target = getPlayerById(targetIdToUse);

  if (!target) {
    setMessage("找不到擊殺目標。", "error");
    renderMessage();
    return;
  }

  if (!target.alive) {
    setMessage("不能擊殺死亡玩家。", "error");
    renderMessage();
    return;
  }

  if (target.team === "wolf") {
    setMessage("目前版本不能擊殺狼人。", "error");
    renderMessage();
    return;
  }

  gameState.nightActions.wolfTargetId = target.id;
  gameState.nightActions.wolfSkipped = false;
  wolfKillDraftTargetId = target.id;
  mobileDraft.wolfTargetId = target.id;
  setMessage(`狼人已選擇今晚擊殺：${target.name}。`);
  renderAll();
}

// 清除夜晚行動
function clearNightActions(options = {}) {
  if (!gameState.nightActions) {
    gameState.nightActions = {
      nightStep: NIGHT_STEPS.WOLF,
      wolfTargetId: null,
      wolfSkipped: false,
      seerTargetId: null,
      seerCheckLocked: false,
      seerSkipped: false,
      witchSaveTargetId: null,
      witchPoisonTargetId: null,
      witchActionLocked: false,
      witchSkipped: false
    };
  }

  gameState.nightActions.nightStep = NIGHT_STEPS.WOLF;
  gameState.nightActions.wolfTargetId = null;
  gameState.nightActions.wolfSkipped = false;
  gameState.nightActions.seerTargetId = null;
  gameState.nightActions.seerCheckLocked = false;
  gameState.nightActions.seerSkipped = false;
  gameState.nightActions.witchSaveTargetId = null;
  gameState.nightActions.witchPoisonTargetId = null;
  gameState.nightActions.witchActionLocked = false;
  gameState.nightActions.witchSkipped = false;

  wolfKillDraftTargetId = "";
  seerCheckDraftTargetId = "";
  witchSaveDraftTargetId = "";
  witchPoisonDraftTargetId = "";
  clearMobileDraft("night");

  if (!options.silent) {
    setMessage("夜晚行動已清除。");
    renderAll();
  }
}

// 結算夜晚行動
function resolveNightActions(options = {}) {
  const actions = gameState.nightActions || {};
  const wolfTargetId = actions.wolfTargetId || null;
  const witchSaveTargetId = actions.witchSaveTargetId || null;
  const witchPoisonTargetId = actions.witchPoisonTargetId || null;

  if (witchSaveTargetId && witchPoisonTargetId) {
    gameState.lastNightResult = {
      dayNumber: gameState.dayNumber,
      reason: "invalid_witch_double_action",
      deaths: [],
      killedPlayerId: null,
      killedPlayerName: null,
      savedPlayerId: null,
      savedPlayerName: null,
      usedAntidote: false,
      usedPoison: false
    };

    if (!options.silent) {
      setMessage("夜晚結算被阻擋：女巫不可同夜同時使用解藥與毒藥。請清除女巫行動後重新選擇。", "error");
      renderAll();
    }

    return false;
  }

  const deathsById = new Map();
  let savedPlayer = null;
  let invalidReason = null;

  const wolfTarget = wolfTargetId ? getPlayerById(wolfTargetId) : null;

  if (wolfTargetId && (!wolfTarget || !wolfTarget.alive || wolfTarget.team === "wolf")) {
    invalidReason = "invalid_target";
  }

  if (wolfTarget && wolfTarget.alive && wolfTarget.team !== "wolf") {
    if (witchSaveTargetId === wolfTarget.id) {
      savedPlayer = wolfTarget;
    } else {
      deathsById.set(wolfTarget.id, {
        player: wolfTarget,
        reason: "wolf_kill"
      });
    }
  }

  const poisonTarget = witchPoisonTargetId ? getPlayerById(witchPoisonTargetId) : null;

  if (poisonTarget && poisonTarget.alive) {
    // 若同一位玩家同時被狼刀和毒藥命中，只記錄一筆死亡，原因以女巫毒殺為主。
    deathsById.set(poisonTarget.id, {
      player: poisonTarget,
      reason: "witch_poison"
    });
  }

  const deaths = Array.from(deathsById.values());

  deaths.forEach((death) => {
    death.player.alive = false;
    addDeathLog(death.player, death.reason);
  });

  gameState.lastNightResult = {
    dayNumber: gameState.dayNumber,
    reason: deaths.length > 0 ? "deaths" : (invalidReason || "no_death"),
    deaths: deaths.map((death) => {
      return {
        playerId: death.player.id,
        playerName: death.player.name,
        reason: death.reason
      };
    }),
    killedPlayerId: deaths[0] ? deaths[0].player.id : null,
    killedPlayerName: deaths[0] ? deaths[0].player.name : null,
    savedPlayerId: savedPlayer ? savedPlayer.id : null,
    savedPlayerName: savedPlayer ? savedPlayer.name : null,
    usedAntidote: Boolean(witchSaveTargetId),
    usedPoison: Boolean(witchPoisonTargetId)
  };

  pruneInvalidVotes();
  gameState.winner = evaluateWinCondition();
  clearNightActions({ silent: true });

  if (!options.silent) {
    if (gameState.winner) {
      setPhase(PHASES.GAME_OVER);
      setMessage(`${getLastNightMessage()} ${getWinnerTitle(gameState.winner)}`, gameState.winner === "draw" ? "info" : "success");
    } else {
      setMessage(getLastNightMessage());
    }

    renderAll();
  }

  return true;
}

// 取得最近夜晚結果訊息
// v0.0.7.1 修正：這是公開訊息，只公告死亡名單或平安夜。
// 不公開死因，也不公開女巫是否用解藥救人，避免正式遊戲資訊洩漏。
function getLastNightMessage() {
  if (!gameState.lastNightResult) {
    return "進入白天討論。";
  }

  const result = gameState.lastNightResult;

  if (result.deaths && result.deaths.length > 0) {
    const deathNames = result.deaths.map((death) => death.playerName).join("、");
    return `昨晚死亡：${deathNames}。`;
  }

  if (result.reason === "no_death" || result.savedPlayerName) {
    return "昨晚平安夜，沒有人死亡。";
  }

  if (result.reason === "invalid_target") {
    return "昨晚沒有有效死亡結果。";
  }

  if (result.reason === "invalid_witch_double_action") {
    return "夜晚結算被阻擋：女巫不可同夜同時使用解藥與毒藥。";
  }

  return "進入白天討論。";
}

// v0.0.6 新增：取得預言家玩家
function getSeerPlayer() {
  return gameState.players.find((player) => player.role === "預言家") || null;
}

// v0.0.6 新增：判斷預言家是否可以行動
function canSeerAct() {
  const seer = getSeerPlayer();
  return Boolean(seer && seer.alive);
}

// v0.0.6 新增：取得預言家可查驗目標
function getSeerCheckTargets() {
  const seer = getSeerPlayer();

  if (!seer || !seer.alive) {
    return [];
  }

  return gameState.players.filter((player) => {
    return player.alive && player.id !== seer.id;
  });
}

// v0.0.6 新增：建立查驗結果
function createSeerResult(target) {
  return {
    dayNumber: gameState.dayNumber,
    targetPlayerId: target.id,
    targetPlayerName: target.name,
    targetTeam: target.team,
    resultText: target.team === "wolf" ? "狼人" : "好人"
  };
}

// v0.0.6 新增：確認預言家查驗
function submitSeerCheck(targetId) {
  const targetIdToUse = targetId || mobileDraft.seerTargetId || seerCheckDraftTargetId;
  if (gameState.nightActions && gameState.nightActions.seerCheckLocked) {
    setMessage("預言家本晚已完成查驗，不能更改目標。", "error");
    renderMessage();
    return;
  }

  if (gameState.phase !== PHASES.NIGHT) {
    setMessage("目前不是夜晚階段，不能查驗。", "error");
    renderMessage();
    return;
  }

  const seer = getSeerPlayer();

  if (!seer) {
    setMessage("場上沒有預言家。", "error");
    renderMessage();
    return;
  }

  if (!seer.alive) {
    setMessage("預言家已死亡，不能查驗。", "error");
    renderMessage();
    return;
  }

  const target = getPlayerById(targetIdToUse);

  if (!target) {
    setMessage("請選擇查驗目標。", "error");
    renderMessage();
    return;
  }

  if (!target.alive) {
    setMessage("不能查驗死亡玩家。", "error");
    renderMessage();
    return;
  }

  if (target.id === seer.id) {
    setMessage("預言家不能查驗自己。", "error");
    renderMessage();
    return;
  }

  gameState.nightActions.seerTargetId = target.id;
  gameState.nightActions.seerSkipped = false;
  seerCheckDraftTargetId = target.id;
  mobileDraft.seerTargetId = target.id;
  gameState.nightActions.seerCheckLocked = true;
  gameState.lastSeerResult = createSeerResult(target);

  setMessage(`預言家查驗完成：${target.name} 是 ${gameState.lastSeerResult.resultText}。本晚查驗已鎖定，不能更改。`);
  renderAll();
}

// v0.0.6 新增：清除預言家查驗
function clearSeerAction(options = {}) {
  if (!gameState.nightActions) {
    gameState.nightActions = {
      nightStep: NIGHT_STEPS.WOLF,
      wolfTargetId: null,
      wolfSkipped: false,
      seerTargetId: null,
      seerCheckLocked: false,
      seerSkipped: false,
      witchSaveTargetId: null,
      witchPoisonTargetId: null,
      witchActionLocked: false,
      witchSkipped: false
    };
  }

  if (gameState.nightActions.seerCheckLocked && !gameState.nightActions.seerSkipped && !options.force) {
    setMessage("預言家本晚已完成查驗，正式流程不能清除或更改。", "error");
    renderMessage();
    return;
  }

  gameState.nightActions.seerTargetId = null;
  gameState.nightActions.seerCheckLocked = false;
  gameState.nightActions.seerSkipped = false;
  gameState.lastSeerResult = null;
  seerCheckDraftTargetId = "";

  if (!options.silent) {
    setMessage(options.force ? "DEV_MODE：預言家查驗已強制清除。" : "預言家查驗目標已清除。");
    renderAll();
  }
}

// v0.0.6 新增：隨機選一名預言家查驗目標
function randomSelectSeerCheckTarget() {
  if (gameState.phase !== PHASES.NIGHT) {
    setMessage("目前不是夜晚階段，不能隨機選擇查驗目標。", "error");
    renderMessage();
    return;
  }

  if (gameState.nightActions && gameState.nightActions.seerCheckLocked) {
    setMessage("預言家本晚已完成查驗，不能再隨機更換目標。", "error");
    renderMessage();
    return;
  }

  if (!canSeerAct()) {
    const seer = getSeerPlayer();
    setMessage(seer ? "預言家已死亡，不能查驗。" : "場上沒有預言家。", "error");
    renderMessage();
    return;
  }

  const targets = getSeerCheckTargets();

  if (targets.length === 0) {
    setMessage("目前沒有可查驗的存活目標。", "error");
    renderMessage();
    return;
  }

  const randomTarget = getRandomItem(targets);
  gameState.nightActions.seerTargetId = randomTarget.id;
  gameState.nightActions.seerCheckLocked = false;
  gameState.nightActions.seerSkipped = false;
  seerCheckDraftTargetId = randomTarget.id;
  gameState.lastSeerResult = null;

  setMessage(`已隨機選擇預言家查驗目標：${randomTarget.name}。按「確認預言家查驗」後才會得到結果並鎖定。`);
  renderAll();
}

// v0.0.7 新增：取得女巫玩家
function getWitchPlayer() {
  return gameState.players.find((player) => player.role === "女巫") || null;
}

// v0.0.7 新增：判斷女巫是否可以行動
function canWitchAct() {
  const witch = getWitchPlayer();
  return Boolean(witch && witch.alive);
}

// v0.0.7 新增：取得今晚狼人擊殺目標玩家
function getWolfTargetPlayer() {
  const wolfTargetId = gameState.nightActions ? gameState.nightActions.wolfTargetId : null;
  return wolfTargetId ? getPlayerById(wolfTargetId) : null;
}

// v0.0.7 新增：女巫是否可以救指定目標
function canWitchSaveTarget(target) {
  const witch = getWitchPlayer();

  if (!witch || !witch.alive) return false;
  if (!gameState.witchState || !gameState.witchState.hasAntidote) return false;
  if (!target || !target.alive) return false;

  if (target.id === witch.id && gameState.dayNumber !== 1) {
    return false;
  }

  return true;
}

// v0.0.7 新增：取得女巫可毒殺目標
function getWitchPoisonTargets() {
  const witch = getWitchPlayer();

  if (!witch || !witch.alive || !gameState.witchState || !gameState.witchState.hasPoison) {
    return [];
  }

  return gameState.players.filter((player) => {
    return player.alive && player.id !== witch.id;
  });
}

// v0.0.7 新增：確認女巫行動
function submitWitchAction() {
  if (gameState.phase !== PHASES.NIGHT) {
    setMessage("目前不是夜晚階段，女巫不能行動。", "error");
    renderMessage();
    return;
  }

  const witch = getWitchPlayer();

  if (!witch) {
    setMessage("場上沒有女巫。", "error");
    renderMessage();
    return;
  }

  if (!witch.alive) {
    setMessage("女巫已死亡，不能行動。", "error");
    renderMessage();
    return;
  }

  if (gameState.nightActions && gameState.nightActions.witchActionLocked) {
    setMessage("女巫本晚已確認行動，不能更改。", "error");
    renderMessage();
    return;
  }

  const saveTargetId = mobileDraft.witchSaveTargetId || witchSaveDraftTargetId || "";
  const poisonTargetId = mobileDraft.witchPoisonTargetId || witchPoisonDraftTargetId || "";

  // v0.0.8 標準規則：女巫不可同夜雙用。
  // 這裡放在 submit 函式前段，避免狀態先被寫入再回頭補救。
  if (saveTargetId && poisonTargetId) {
    setMessage("v0.0.8 標準規則：女巫不可同夜同時使用解藥與毒藥。請只選一種行動。", "error");
    renderMessage();
    return;
  }

  let saveTarget = null;
  let poisonTarget = null;

  if (saveTargetId) {
    saveTarget = getPlayerById(saveTargetId);
    const wolfTarget = getWolfTargetPlayer();

    if (!gameState.witchState.hasAntidote) {
      setMessage("女巫已經沒有解藥。", "error");
      renderMessage();
      return;
    }

    if (!wolfTarget || wolfTarget.id !== saveTargetId) {
      setMessage("解藥只能用在今晚被狼人擊殺的玩家。", "error");
      renderMessage();
      return;
    }

    if (!canWitchSaveTarget(saveTarget)) {
      setMessage(saveTarget && saveTarget.id === witch.id ? "第 2 天夜晚起女巫不可自救。" : "目前不能對該目標使用解藥。", "error");
      renderMessage();
      return;
    }
  }

  if (poisonTargetId) {
    poisonTarget = getPlayerById(poisonTargetId);

    if (!gameState.witchState.hasPoison) {
      setMessage("女巫已經沒有毒藥。", "error");
      renderMessage();
      return;
    }

    if (!poisonTarget) {
      setMessage("找不到毒藥目標。", "error");
      renderMessage();
      return;
    }

    if (!poisonTarget.alive) {
      setMessage("不能毒殺死亡玩家。", "error");
      renderMessage();
      return;
    }

    if (poisonTarget.id === witch.id) {
      setMessage("女巫不能毒自己。", "error");
      renderMessage();
      return;
    }
  }

  gameState.nightActions.witchSaveTargetId = saveTarget ? saveTarget.id : null;
  gameState.nightActions.witchPoisonTargetId = poisonTarget ? poisonTarget.id : null;
  gameState.nightActions.witchActionLocked = true;
  gameState.nightActions.witchSkipped = !saveTarget && !poisonTarget;

  if (saveTarget) {
    gameState.witchState.hasAntidote = false;
  }

  if (poisonTarget) {
    gameState.witchState.hasPoison = false;
  }

  const actionTexts = [];

  if (saveTarget) {
    actionTexts.push(`使用解藥救 ${saveTarget.name}`);
  }

  if (poisonTarget) {
    actionTexts.push(`使用毒藥毒殺 ${poisonTarget.name}`);
  }

  if (actionTexts.length === 0) {
    actionTexts.push("不使用藥水");
  }

  setMessage(`女巫行動已確認：${actionTexts.join("，")}。本晚女巫行動已鎖定。`);
  renderAll();
}

// v0.0.7 新增：清除女巫行動
function clearWitchAction(options = {}) {
  if (!gameState.nightActions) {
    gameState.nightActions = {
      nightStep: NIGHT_STEPS.WOLF,
      wolfTargetId: null,
      wolfSkipped: false,
      seerTargetId: null,
      seerCheckLocked: false,
      seerSkipped: false,
      witchSaveTargetId: null,
      witchPoisonTargetId: null,
      witchActionLocked: false,
      witchSkipped: false
    };
  }

  if (gameState.nightActions.witchActionLocked && !gameState.nightActions.witchSkipped && !options.force) {
    setMessage("女巫本晚已確認行動，正式流程不能清除或更改。", "error");
    renderMessage();
    return;
  }

  gameState.nightActions.witchSaveTargetId = null;
  gameState.nightActions.witchPoisonTargetId = null;
  gameState.nightActions.witchActionLocked = false;
  gameState.nightActions.witchSkipped = false;
  witchSaveDraftTargetId = "";
  witchPoisonDraftTargetId = "";
  mobileDraft.witchSaveTargetId = "";
  mobileDraft.witchPoisonTargetId = "";

  if (!options.silent) {
    setMessage(options.force ? "DEV_MODE：女巫行動已強制清除。" : "女巫行動已清除。");
    renderAll();
  }
}

// v0.0.7 新增：女巫行動鎖定後，禁止再更改狼人擊殺目標
function isWolfActionLockedByWitch() {
  return Boolean(gameState.nightActions && gameState.nightActions.witchActionLocked);
}

// DEV_MODE：確保至少有一局可測試的遊戲
function devEnsureStartedGame() {
  if (gameState.players.length === 0) {
    fillTestPlayersByCount(6);
  }

  if (!gameState.started) {
    startGame();
  }
}

// DEV_MODE：快速進入夜晚
function devGoToNightPhase() {
  devEnsureStartedGame();

  if (!gameState.started) {
    setMessage("無法建立測試局，請確認玩家人數。", "error");
    renderMessage();
    return;
  }

  if (gameState.winner) {
    setMessage("遊戲已分出勝負，請重新開始後再測試夜晚。", "error");
    renderMessage();
    return;
  }

  gameState.dayNumber = Math.max(gameState.dayNumber, 1);
  resetVotes();
  clearNightActions({ silent: true });
  gameState.lastSeerResult = null;
  setPhase(PHASES.NIGHT);
  setMessage(`DEV_MODE：已快速進入第 ${gameState.dayNumber} 天夜晚。`);
  renderAll();
}

// DEV_MODE：隨機狼人擊殺並進入白天
// 注意：這是快測按鈕，每按一次只模擬一個夜晚，最多擊殺一名好人。
function devRandomWolfKillAndGoDay() {
  if (gameState.winner) {
    setMessage("遊戲已分出勝負，不能再執行隨機狼人擊殺。請先重新開始。", "error");
    renderMessage();
    return;
  }

  // v0.0.7.1 修正：女巫行動確認後，不能再用 DEV_MODE 繞過鎖定改刀。
  if (isWolfActionLockedByWitch()) {
    setMessage("女巫行動已鎖定，不能使用 DEV_MODE 隨機改變狼人擊殺目標。請直接按「進入下一階段」結算目前夜晚。", "error");
    renderMessage();
    return;
  }

  if (gameState.phase !== PHASES.NIGHT) {
    devGoToNightPhase();

    // devGoToNightPhase 可能因為防呆而失敗。
    // 如果沒有成功進入夜晚，就不能繼續往下殺人。
    if (gameState.phase !== PHASES.NIGHT) {
      return;
    }
  }

  const targets = getWolfKillTargets();

  if (targets.length === 0) {
    resolveNightActions({ silent: true });
  } else {
    const randomTarget = getRandomItem(targets);
    gameState.nightActions.wolfTargetId = randomTarget.id;
    wolfKillDraftTargetId = randomTarget.id;
    mobileDraft.wolfTargetId = randomTarget.id;
    resolveNightActions({ silent: true });
  }

  if (gameState.winner) {
    setPhase(PHASES.GAME_OVER);
    setMessage(getWinnerTitle(gameState.winner), gameState.winner === "draw" ? "info" : "success");
  } else {
    setPhase(PHASES.DAY_DISCUSSION);
    setMessage(`${getLastNightMessage()} DEV_MODE：本次只模擬 1 個夜晚。`);
  }

  renderAll();
}

// DEV_MODE：隨機預言家查驗
function devRandomSeerCheck() {
  if (gameState.winner) {
    setMessage("遊戲已分出勝負，不能再執行預言家查驗。請先重新開始。", "error");
    renderMessage();
    return;
  }

  if (gameState.phase !== PHASES.NIGHT) {
    devGoToNightPhase();

    if (gameState.phase !== PHASES.NIGHT) {
      return;
    }
  }

  if (gameState.nightActions && gameState.nightActions.seerCheckLocked) {
    setMessage("預言家本晚已完成查驗。若要重新測試，請先按 DEV_MODE「清除預言家查驗」。", "error");
    renderMessage();
    return;
  }

  const targets = getSeerCheckTargets();

  if (targets.length === 0) {
    setMessage("目前沒有可查驗的存活目標。", "error");
    renderMessage();
    return;
  }

  const randomTarget = getRandomItem(targets);
  submitSeerCheck(randomTarget.id);
}

// DEV_MODE：清除預言家查驗
function devClearSeerCheck() {
  clearSeerAction({ force: true });
}

// DEV_MODE：快測隨機女巫毒人
function devRandomWitchPoison() {
  if (gameState.winner) {
    setMessage("遊戲已分出勝負，不能再執行女巫毒人。請先重新開始。", "error");
    renderMessage();
    return;
  }

  if (gameState.phase !== PHASES.NIGHT) {
    devGoToNightPhase();

    if (gameState.phase !== PHASES.NIGHT) {
      return;
    }
  }

  const witch = getWitchPlayer();

  if (!witch) {
    setMessage("場上沒有女巫。", "error");
    renderMessage();
    return;
  }

  if (!witch.alive) {
    setMessage("女巫已死亡，不能毒人。", "error");
    renderMessage();
    return;
  }

  if (!gameState.witchState.hasPoison) {
    setMessage("女巫已經沒有毒藥。", "error");
    renderMessage();
    return;
  }

  if (gameState.nightActions.witchActionLocked) {
    setMessage("女巫本晚已確認行動。若要重新測試，請先進入下一夜或重新開始。", "error");
    renderMessage();
    return;
  }

  const targets = getWitchPoisonTargets();

  if (targets.length === 0) {
    setMessage("目前沒有可毒殺的存活目標。", "error");
    renderMessage();
    return;
  }

  const randomTarget = getRandomItem(targets);
  witchSaveDraftTargetId = "";
  witchPoisonDraftTargetId = randomTarget.id;
  mobileDraft.witchSaveTargetId = "";
  mobileDraft.witchPoisonTargetId = randomTarget.id;
  submitWitchAction();
}

// DEV_MODE：重置女巫藥水
function devResetWitchPotions() {
  resetWitchState();
  setMessage("DEV_MODE：女巫解藥與毒藥已重置。如果女巫行動已鎖定，請再按「清除女巫行動」解鎖本晚操作。");
  renderAll();
}

// DEV_MODE：強制清除女巫行動
function devClearWitchAction() {
  clearWitchAction({ force: true });
}

// DEV_MODE：快速進入投票階段
function devGoToVotePhase() {
  devEnsureStartedGame();

  if (!gameState.started) {
    setMessage("無法建立測試局，請確認玩家人數。", "error");
    renderMessage();
    return;
  }

  gameState.winner = null;
  resetVotes();
  gameState.lastVoteResult = null;
  gameState.dayNumber = Math.max(gameState.dayNumber, 1);
  setPhase(PHASES.VOTE);
  setMessage("DEV_MODE：已快速進入投票階段。");
  renderAll();
}

// DEV_MODE：隨機投票並直接結算
function devAutoVoteAndResolve() {
  if (gameState.phase !== PHASES.VOTE) {
    devGoToVotePhase();
  }

  if (getAlivePlayers().length <= 1) {
    setMessage("存活玩家不足，無法隨機投票並結算。", "error");
    renderMessage();
    return;
  }

  autoFillRemainingVotes();
  resolveVote();
}

// DEV_MODE：測試好人勝利
function devForceGoodWin() {
  devEnsureStartedGame();

  if (!gameState.started) {
    setMessage("無法建立測試局。", "error");
    renderMessage();
    return;
  }

  gameState.players.forEach((player) => {
    if (player.team === "wolf" && player.alive) {
      player.alive = false;
      addDeathLog(player, "dev_good_win");
    }
  });

  pruneInvalidVotes();
  gameState.winner = evaluateWinCondition();

  if (gameState.winner === "good") {
    setPhase(PHASES.GAME_OVER);
    setMessage("DEV_MODE：已讓所有狼人出局，好人陣營勝利。", "success");
  } else {
    setMessage("DEV_MODE：好人勝利測試未成功，請檢查角色配置。", "error");
  }

  renderAll();
}

// DEV_MODE：測試狼人勝利
function devForceWolfWin() {
  devEnsureStartedGame();

  if (!gameState.started) {
    setMessage("無法建立測試局。", "error");
    renderMessage();
    return;
  }

  const aliveGoods = gameState.players.filter((player) => {
    return player.alive && player.team === "good";
  });

  for (const player of aliveGoods) {
    const currentWinner = evaluateWinCondition();

    if (currentWinner === "wolf") {
      break;
    }

    player.alive = false;
    addDeathLog(player, "dev_wolf_win");
  }

  pruneInvalidVotes();
  gameState.winner = evaluateWinCondition();

  if (gameState.winner === "wolf") {
    setPhase(PHASES.GAME_OVER);
    setMessage("DEV_MODE：已讓狼人陣營達成勝利條件。", "success");
  } else {
    setMessage("DEV_MODE：狼人勝利測試未成功，請檢查角色配置。", "error");
  }

  renderAll();
}

// DEV_MODE：清空本輪投票
function devClearVotes() {
  gameState.votes = {};
  gameState.lastVoteResult = null;
  setMessage("DEV_MODE：已清空本輪投票。");
  renderAll();
}

// DEV_MODE：強制進入下一夜
function devForceNextNight() {
  if (!gameState.started) {
    setMessage("遊戲尚未開始。", "error");
    renderMessage();
    return;
  }

  if (gameState.winner) {
    setMessage("遊戲已分出勝負，不能進入下一夜。", "error");
    renderMessage();
    return;
  }

  gameState.dayNumber = Math.max(gameState.dayNumber + 1, 1);
  resetVotes();
  clearNightActions({ silent: true });
  gameState.lastVoteResult = null;
  gameState.lastSeerResult = null;
  setPhase(PHASES.NIGHT);
  setMessage(`DEV_MODE：已強制進入第 ${gameState.dayNumber} 天夜晚。`);
  renderAll();
}

// 設定訊息
function setMessage(text, type = "info") {
  gameState.message = text;
  gameState.messageType = type;
}

// 統一更新畫面
// 注意：renderAll 不會重新繪製輸入框區塊，避免使用者輸入時失去游標焦點。

// 計算目前角色數量
function countRoles(players = gameState.players) {
  return players.reduce((counts, player) => {
    if (!player.role) {
      return counts;
    }

    counts[player.role] = (counts[player.role] || 0) + 1;
    return counts;
  }, {});
}

// v0.0.8 新增：狀態健康檢查器。
// 這個函式不直接修正狀態，只回報錯誤/警告，避免 DEV_MODE 或邊界流程悄悄造成不可能狀態。
function checkSystemConsistency() {
  const errors = [];
  const warnings = [];
  const playerIds = new Set();

  gameState.players.forEach((player) => {
    if (playerIds.has(player.id)) {
      errors.push(`玩家 ID 重複：${player.id}`);
    }
    playerIds.add(player.id);

    if (!player.name || !player.name.trim()) {
      warnings.push(`玩家 ${player.id} 沒有名稱。`);
    }

    if (player.role && !["狼人", "預言家", "女巫", "平民"].includes(player.role)) {
      errors.push(`${player.name} 的角色不明：${player.role}`);
    }

    if (player.team && !["wolf", "good"].includes(player.team)) {
      errors.push(`${player.name} 的陣營不明：${player.team}`);
    }

    if (player.role && player.team !== getTeamByRole(player.role)) {
      errors.push(`${player.name} 的角色與陣營不一致。`);
    }
  });

  if (gameState.started) {
    const config = getRoleConfigByPlayerCount(gameState.players.length);

    if (!config) {
      errors.push(`遊戲已開始，但 ${gameState.players.length} 人不是標準支援人數。`);
    } else {
      const roleCounts = countRoles();

      if ((roleCounts["狼人"] || 0) !== config.wolves) {
        errors.push(`狼人數量異常：目前 ${roleCounts["狼人"] || 0}，標準應為 ${config.wolves}。`);
      }

      if ((roleCounts["預言家"] || 0) !== config.seers) {
        errors.push(`預言家數量異常：目前 ${roleCounts["預言家"] || 0}，標準應為 ${config.seers}。`);
      }

      if ((roleCounts["女巫"] || 0) !== config.witches) {
        errors.push(`女巫數量異常：目前 ${roleCounts["女巫"] || 0}，標準應為 ${config.witches}。`);
      }

      if ((roleCounts["平民"] || 0) !== config.villagers) {
        errors.push(`平民數量異常：目前 ${roleCounts["平民"] || 0}，標準應為 ${config.villagers}。`);
      }
    }

    gameState.players.forEach((player) => {
      if (!player.role || !player.team) {
        errors.push(`${player.name} 已在遊戲中，但尚未分配角色或陣營。`);
      }
    });
  }

  const actions = gameState.nightActions || {};
  const nightTargetChecks = [
    { id: actions.wolfTargetId, label: "狼人擊殺目標", allowWolf: false },
    { id: actions.seerTargetId, label: "預言家查驗目標", allowWolf: true },
    { id: actions.witchSaveTargetId, label: "女巫解藥目標", allowWolf: true },
    { id: actions.witchPoisonTargetId, label: "女巫毒藥目標", allowWolf: true }
  ];

  nightTargetChecks.forEach((check) => {
    if (!check.id) {
      return;
    }

    const target = getPlayerById(check.id);

    if (!target) {
      errors.push(`${check.label} 指向不存在的玩家 ID：${check.id}`);
      return;
    }

    if (!target.alive) {
      errors.push(`${check.label} 指向死亡玩家：${target.name}`);
    }

    if (!check.allowWolf && target.team === "wolf") {
      errors.push(`${check.label} 不應指向狼人：${target.name}`);
    }
  });

  if (actions.witchSaveTargetId && actions.witchPoisonTargetId) {
    errors.push("女巫同夜同時使用解藥與毒藥，違反 v0.0.8 標準規則。");
  }

  if (actions.witchSaveTargetId && gameState.witchState && !gameState.witchState.hasAntidote) {
    errors.push("女巫解藥已用過，但目前夜晚行動仍指定了解藥目標。");
  }

  if (actions.witchPoisonTargetId && gameState.witchState && !gameState.witchState.hasPoison) {
    errors.push("女巫毒藥已用過，但目前夜晚行動仍指定了毒藥目標。");
  }

  const witch = getWitchPlayer();

  if (
    actions.witchSaveTargetId &&
    witch &&
    actions.witchSaveTargetId === witch.id &&
    gameState.dayNumber >= 2
  ) {
    errors.push("女巫在第 2 天夜晚起嘗試自救，違反自救規則。");
  }

  if (
    actions.witchPoisonTargetId &&
    witch &&
    actions.witchPoisonTargetId === witch.id
  ) {
    errors.push("女巫不能毒自己，但目前夜晚行動指定女巫為毒藥目標。");
  }

  if (gameState.phase === PHASES.VOTE) {
    Object.entries(gameState.votes || {}).forEach(([voterId, targetId]) => {
      const voter = getPlayerById(voterId);
      const target = getPlayerById(targetId);

      if (!voter) {
        errors.push(`投票資料中有不存在的投票者：${voterId}`);
        return;
      }

      if (!target) {
        errors.push(`投票資料中有不存在的目標：${targetId}`);
        return;
      }

      if (!voter.alive) {
        errors.push(`死亡玩家仍有投票資料：${voter.name}`);
      }

      if (!target.alive) {
        errors.push(`投票目標已死亡：${target.name}`);
      }

      if (voter.id === target.id) {
        errors.push(`${voter.name} 投給自己，違反投票規則。`);
      }
    });
  }

  if (gameState.winner && gameState.phase !== PHASES.GAME_OVER && gameState.phase !== PHASES.VOTE_RESULT) {
    warnings.push(`勝負已分出 (${formatTeamName(gameState.winner)})，但目前階段仍是 ${PHASE_LABELS[gameState.phase]}。`);
  }

  if (!gameState.winner && gameState.phase === PHASES.GAME_OVER) {
    warnings.push("目前是遊戲結束階段，但 winner 尚未設定。");
  }

  const status = errors.length > 0 ? "error" : (warnings.length > 0 ? "warning" : "ok");

  return {
    status,
    errors,
    warnings
  };
}

// 產生 DEV_MODE 狀態健康檢查 HTML
function renderConsistencyReportHtml(report) {
  const statusText = report.status === "ok" ? "正常" : (report.status === "warning" ? "有警告" : "有錯誤");
  const statusClass = report.status === "ok" ? "success" : (report.status === "warning" ? "warning" : "danger");
  const allItems = [
    ...report.errors.map((item) => ({ type: "錯誤", text: item })),
    ...report.warnings.map((item) => ({ type: "警告", text: item }))
  ];

  if (allItems.length === 0) {
    return `
      <div class="dev-consistency-box ${statusClass}">
        <h3>狀態健康檢查：${statusText}</h3>
        <p>目前沒有偵測到明顯違規狀態。</p>
      </div>
    `;
  }

  return `
    <div class="dev-consistency-box ${statusClass}">
      <h3>狀態健康檢查：${statusText}</h3>
      <ul>
        ${allItems.map((item) => `<li><strong>${item.type}：</strong>${escapeHtml(item.text)}</li>`).join("")}
      </ul>
    </div>
  `;
}



// v0.0.9 新增：主持人下一步提示。
// 這是給不熟電腦的主持人看的白話提示，不改變任何正式規則與 gameState。
function getHostGuideInfo() {
  if (!gameState.started) {
    const count = gameState.players.length;
    const isSupported = Boolean(getRoleConfigByPlayerCount(count));

    if (count === 0) {
      return {
        badge: "等待玩家",
        tone: "muted",
        title: "先新增玩家",
        steps: [
          "請先輸入玩家名稱，按「新增玩家」。",
          `目前標準支援 ${getSupportedPlayerCountsText()} 人局。`,
          "人數到位後，再按「開始遊戲」。"
        ],
        danger: ""
      };
    }

    if (!isSupported) {
      return {
        badge: "人數未標準",
        tone: "warning",
        title: "目前人數還不能開始",
        steps: [
          `目前是 ${count} 人，不是標準局。`,
          `請調整成 ${getSupportedPlayerCountsText()} 人後再開始。`,
          "這樣可以避免角色配置不完整。"
        ],
        danger: ""
      };
    }

    return {
      badge: "可以開始",
      tone: "success",
      title: "人數正確，可以開局",
      steps: [
        `目前是標準 ${count} 人局。`,
        "按「開始遊戲」後，系統會自動分配身分。",
        "開始後玩家名單會鎖定。"
      ],
      danger: ""
    };
  }

  if (gameState.phase === PHASES.ROLE_REVEAL) {
    return {
      badge: "看身分",
      tone: "success",
      title: "請確認身分分配",
      steps: [
        "身分已分配完成。",
        "單機測試版會顯示全部身分；正式多人版未來會改成每個玩家只看自己的身分。",
        "確認後，按「進入下一階段」進入夜晚。"
      ],
      danger: ""
    };
  }

  if (gameState.phase === PHASES.NIGHT) {
    const step = getNightStep();
    const stepDone = isNightStepCompleted(step);

    if (step === NIGHT_STEPS.WOLF) {
      return {
        badge: "狼人行動",
        tone: stepDone ? "success" : "warning",
        title: "第 1 步：狼人請睜眼",
        steps: stepDone
          ? [
              gameState.nightActions.wolfSkipped ? "狼人已選擇本晚不殺。" : "狼人擊殺目標已確認。",
              "請按夜晚面板的「下一步：預言家」。",
              "不要直接天亮，先讓預言家行動。"
            ]
          : [
              "請狼人選擇今晚擊殺目標，或按「跳過本步：狼人不殺」。",
              "完成或跳過後，再按「下一步：預言家」。",
              "這版會依照真實主持順序，不讓三個角色同時操作。"
            ],
        danger: stepDone ? "" : "狼人還沒確認前，不要進入下一階段。"
      };
    }

    if (step === NIGHT_STEPS.SEER) {
      return {
        badge: "預言家行動",
        tone: stepDone ? "success" : "warning",
        title: "第 2 步：預言家請睜眼",
        steps: stepDone
          ? [
              gameState.nightActions.seerSkipped ? "預言家已選擇本晚不查。" : "預言家查驗已完成，結果不會進入白天公告。",
              "請按夜晚面板的「下一步：女巫」。",
              "接著才讓女巫行動。"
            ]
          : [
              "請預言家選擇查驗目標並確認，或按「跳過本步：預言家不查」。",
              "查驗結果是私密資訊。",
              "完成後再進入女巫行動。"
            ],
        danger: stepDone ? "" : "預言家還沒確認前，不要跳到女巫或天亮。"
      };
    }

    if (step === NIGHT_STEPS.WITCH) {
      return {
        badge: "女巫行動",
        tone: stepDone ? "success" : "warning",
        title: "第 3 步：女巫請睜眼",
        steps: stepDone
          ? [
              gameState.nightActions.witchSkipped ? "女巫已選擇本晚不用藥。" : "女巫行動已確認。",
              "請按夜晚面板的「完成夜晚行動」。",
              "完成後再按上方「進入下一階段」天亮。"
            ]
          : [
              "請女巫決定是否使用解藥或毒藥。",
              "女巫也可以選擇不使用藥水並確認，或按「跳過本步：女巫不用藥」。",
              "標準規則：不可同夜救又毒。"
            ],
        danger: stepDone ? "" : "女巫未確認前，不要天亮。"
      };
    }

    return {
      badge: "夜晚可結算",
      tone: "success",
      title: "夜晚流程完成，可以天亮",
      steps: [
        "狼人、預言家、女巫流程都已完成。",
        "按「進入下一階段」公布昨晚結果。",
        "白天公告只會顯示死亡名單或平安夜。"
      ],
      danger: ""
    };
  }

  if (gameState.phase === PHASES.DAY_DISCUSSION) {
    return {
      badge: "白天討論",
      tone: "success",
      title: "請讓玩家討論",
      steps: [
        "白天公告已顯示昨晚死亡結果。",
        "請讓玩家用 Discord 語音討論。",
        "討論結束後，按「進入下一階段」開始投票。"
      ],
      danger: ""
    };
  }

  if (gameState.phase === PHASES.VOTE) {
    let voters = getVotersFromState(gameState);

  if (!localClient.isHost) {
    const viewerPlayer = getViewerPlayerFromState(gameState);
    voters = viewerPlayer && viewerPlayer.alive ? [viewerPlayer] : [];
  }
    const votedCount = Object.keys(gameState.votes || {}).length;

    return {
      badge: "投票中",
      tone: votedCount >= voters.length ? "success" : "warning",
      title: "請完成投票",
      steps: [
        `目前已投票：${votedCount} / ${voters.length}。`,
        "請用投票面板讓每位存活玩家投票。",
        "全部投完後，按「結算投票」。"
      ],
      danger: "投票階段不要按「進入下一階段」，請使用投票面板結算。"
    };
  }

  if (gameState.phase === PHASES.VOTE_RESULT) {
    return {
      badge: gameState.winner ? "勝負已分" : "準備下一夜",
      tone: gameState.winner ? "success" : "muted",
      title: gameState.winner ? "本局已分出勝負" : "投票結果已出爐",
      steps: gameState.winner
        ? [
            getWinnerTitle(gameState.winner),
            "按「進入下一階段」查看遊戲結束畫面。",
            "也可以按「重新開始」開新局。"
          ]
        : [
            "請確認放逐結果。",
            "若沒有分出勝負，按「進入下一階段」進入下一夜。",
            "進入下一夜後，投票會重置。"
          ],
      danger: ""
    };
  }

  if (gameState.phase === PHASES.GAME_OVER) {
    return {
      badge: "遊戲結束",
      tone: "success",
      title: "本局結束",
      steps: [
        getWinnerTitle(gameState.winner),
        "可以查看身分與死亡紀錄。",
        "若要再玩一局，按「重新開始」。"
      ],
      danger: ""
    };
  }

  return {
    badge: "提示",
    tone: "muted",
    title: "請依照目前階段操作",
    steps: ["查看遊戲狀態與下方面板。"],
    danger: ""
  };
}

// 顯示主持人下一步提示
function renderHostGuide() {
  if (!hostGuideBadge || !hostGuideArea) {
    return;
  }

  const guide = getHostGuideInfo();
  hostGuideBadge.textContent = guide.badge;
  hostGuideBadge.className = `badge ${guide.tone}`;

  hostGuideArea.innerHTML = `
    <div class="host-guide-card ${guide.tone}">
      <h3>${escapeHtml(guide.title)}</h3>
      <ol>
        ${guide.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}
      </ol>
      ${guide.danger ? `<p class="host-guide-danger">${escapeHtml(guide.danger)}</p>` : ""}
    </div>
  `;
}



function getMobilePhaseTitle(state) {
  if (state.phase === PHASES.WAITING) return "等待開局";
  if (state.phase === PHASES.ROLE_REVEAL) return "身分揭曉";
  if (state.phase === PHASES.NIGHT) return "夜晚降臨";
  if (state.phase === PHASES.DAY_DISCUSSION) return "白天討論";
  if (state.phase === PHASES.VOTE) return "投票時間";
  if (state.phase === PHASES.VOTE_RESULT) return "投票結果";
  if (state.phase === PHASES.GAME_OVER) return "遊戲結束";
  return "狼人殺之夜";
}

function getMobilePhaseEmoji(state) {
  if (state.phase === PHASES.NIGHT) return "🌙";
  if (state.phase === PHASES.DAY_DISCUSSION) return "☀️";
  if (state.phase === PHASES.VOTE) return "🗳️";
  if (state.phase === PHASES.GAME_OVER) return "🏆";
  if (state.phase === PHASES.ROLE_REVEAL) return "🎴";
  return "🐺";
}

function getMobileVisibleRoleText(player) {
  if (!player.role) {
    return "身分未公開";
  }

  return player.role;
}

function renderMobileGameUI(state) {
  if (!mobileGameArea) {
    return;
  }

  const viewer = getViewerPlayerFromState(state);
  const clientLabel = getLocalClientLabel();
  const phaseTitle = getMobilePhaseTitle(state);
  const phaseEmoji = getMobilePhaseEmoji(state);
  const roleChip = viewer && viewer.role ? `<span class="mobile-role-chip ${getRoleClass(viewer.role)}">${escapeHtml(viewer.role)}</span>` : "";
  const winnerHtml = state.winner ? `<div class="mobile-winner-banner">${escapeHtml(getWinnerTitle(state.winner))}</div>` : "";

  const debugOverlayHtml = MOBILE_DEBUG ? `
    <div class="mobile-debug-overlay">
      [MOBILE_DEBUG] Phase: ${state.phase} | Step: ${state.nightActions ? state.nightActions.nightStep : 'N/A'} | Draft: ${JSON.stringify(mobileDraft)}
    </div>
  ` : "";

  mobileGameArea.innerHTML = `
    <div class="mobile-phone-frame">
      ${debugOverlayHtml}
      <div class="mobile-topbar">
        <div>
          <p class="mobile-kicker">Werewolf Night</p>
          <h2>${phaseEmoji} ${escapeHtml(phaseTitle)}</h2>
        </div>
        <div class="mobile-day-pill">第 ${state.dayNumber} 天</div>
      </div>

      <div class="mobile-client-card">
        <span>${escapeHtml(clientLabel)}</span>
        ${roleChip}
      </div>

      ${winnerHtml}

      ${renderMobileMainCard(state)}

      <div class="mobile-seat-section">
        <div class="mobile-section-heading">
          <span>玩家座位</span>
          <small>${state.players.length} 人</small>
        </div>
        <div class="mobile-seat-grid">
          ${renderMobileSeatCards(state)}
        </div>
      </div>
    </div>
  `;
}

function renderMobileSeatCards(state) {
  if (state.players.length === 0) {
    return `<div class="mobile-empty-seat">尚未加入玩家</div>`;
  }

  return state.players
    .map((player, index) => {
      const deadClass = player.alive ? "" : "is-dead";
      const roleText = player.role ? player.role : "未公開";
      const initial = player.name ? player.name.trim().slice(0, 1) : "?";

      return `
        <div class="mobile-seat-card ${deadClass}">
          <div class="mobile-avatar">${escapeHtml(initial)}</div>
          <div class="mobile-seat-name">${escapeHtml(player.name)}</div>
          <div class="mobile-seat-meta">
            <span>${player.alive ? "存活" : "死亡"}</span>
            <span>${escapeHtml(roleText)}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderMobileMainCard(state) {
  if (state.phase === PHASES.WAITING) {
    return renderMobileWaitingCard(state);
  }

  if (state.phase === PHASES.ROLE_REVEAL) {
    return renderMobileRoleRevealCard(state);
  }

  if (state.phase === PHASES.NIGHT) {
    return renderMobileNightCard(state);
  }

  if (state.phase === PHASES.DAY_DISCUSSION) {
    return renderMobileDayCard(state);
  }

  if (state.phase === PHASES.VOTE) {
    return renderMobileVoteCard(state);
  }

  if (state.phase === PHASES.VOTE_RESULT) {
    return renderMobileVoteResultCard(state);
  }

  if (state.phase === PHASES.GAME_OVER) {
    return renderMobileGameOverCard(state);
  }

  return `
    <div class="mobile-main-card">
      <h3>準備中</h3>
      <p>目前階段：${escapeHtml(PHASE_LABELS[state.phase] || state.phase)}</p>
    </div>
  `;
}

function renderMobileWaitingCard(state) {
  const supportedText = getSupportedPlayerCountsText();

  if (!localClient.isHost) {
    return `
      <div class="mobile-main-card calm">
        <div class="mobile-hero-icon">⏳</div>
        <h3>等待主持人開局</h3>
        <p>房間準備中，請等主持人加入玩家並開始遊戲。</p>
      </div>
    `;
  }

  return `
    <div class="mobile-main-card">
      <div class="mobile-hero-icon">🐺</div>
      <h3>建立玩家名單</h3>
      <p>標準支援 ${escapeHtml(supportedText)} 人局。手機版先保留單機快速測試流程。</p>

      <div class="mobile-input-row">
        <input id="mobilePlayerNameInput" type="text" placeholder="輸入玩家名稱" autocomplete="off" />
        <button type="button" data-mobile-intent="ADD_PLAYER">加入</button>
      </div>

      <div class="mobile-action-row">
        <button type="button" data-mobile-intent="FILL_TEST_PLAYERS" data-payload='{"count":6}'>快速 6 人</button>
        <button type="button" data-mobile-intent="START_GAME" class="primary">開始遊戲</button>
      </div>
    </div>
  `;
}

function renderMobileRoleRevealCard(state) {
  const viewer = getViewerPlayerFromState(state);
  const visibleRole = viewer && viewer.role ? viewer.role : null;

  if (!localClient.isHost && viewer) {
    return `
      <div class="mobile-main-card role-reveal">
        <div class="mobile-hero-icon">🎴</div>
        <h3>你的身分</h3>
        <div class="mobile-big-role ${getRoleClass(visibleRole)}">${escapeHtml(visibleRole || "未公開")}</div>
        <p>${visibleRole === "狼人" ? "你可以在夜晚與狼隊一起選擇目標。" : "請隱藏自己的身分，等待白天討論。"}</p>
      </div>
    `;
  }

  return `
    <div class="mobile-main-card role-reveal">
      <div class="mobile-hero-icon">🎴</div>
      <h3>身分已分配</h3>
      <p>主持人可確認所有玩家身分。玩家視角只會看到自己的身分。</p>
      ${localClient.isHost ? `<button type="button" data-mobile-intent="NEXT_PHASE" class="primary cta-next-phase">開始第一夜</button>` : ""}
    </div>
  `;
}

function renderMobileNightCard(state) {
  const step = state.nightActions ? state.nightActions.nightStep : NIGHT_STEPS.WOLF;
  const viewer = getViewerPlayerFromState(state);

  if (localClient.isHost) {
    return renderMobileHostNightCard(state, step);
  }

  if (!viewer) {
    return `
      <div class="mobile-main-card night">
        <div class="mobile-hero-icon">🌙</div>
        <h3>夜晚降臨</h3>
        <p>尚未綁定玩家身分，請等待主持人。</p>
      </div>
    `;
  }

  if (step === NIGHT_STEPS.WOLF && viewer.role === "狼人") {
    return renderMobileWolfActionCard(state);
  }

  if (step === NIGHT_STEPS.SEER && viewer.role === "預言家") {
    return renderMobileSeerActionCard(state);
  }

  if (step === NIGHT_STEPS.WITCH && viewer.role === "女巫") {
    return renderMobileWitchActionCard(state);
  }

  if (step === NIGHT_STEPS.READY) {
    return `
      <div class="mobile-main-card night">
        <div class="mobile-hero-icon">🌙</div>
        <h3>夜晚即將結束</h3>
        <p>所有夜晚行動已完成，請等待天亮公告。</p>
      </div>
    `;
  }

  return `
    <div class="mobile-main-card night">
      <div class="mobile-hero-icon">🌙</div>
      <h3>請閉眼等待</h3>
      <p>目前是其他角色的夜晚行動。</p>
      <p class="mobile-hint">你的畫面不會顯示其他角色的秘密資訊。</p>
    </div>
  `;
}

function renderMobileHostNightCard(state, step) {
  const stepLabel = NIGHT_STEP_LABELS[step] || "夜晚";
  const stepDone = isNightStepCompleted(step);
  const canGoPrevious = NIGHT_STEP_ORDER.indexOf(step) > 0;
  const isReady = step === NIGHT_STEPS.READY;
  const nextLabel = isReady ? "天亮" : (stepDone ? "下一步" : "先完成或跳過");
  const nextDisabled = !isReady && !stepDone ? "disabled" : "";

  return `
    <div class="mobile-main-card night host-night">
      <div class="mobile-hero-icon">🌙</div>
      <h3>主持流程：${escapeHtml(stepLabel)}</h3>
      <p>${stepDone || isReady ? "本步驟已完成，可以繼續推進。" : "請先在這張卡片完成本步驟，或按跳過。"}</p>
      <div class="mobile-night-progress">
        ${renderNightStepProgressHtml(step)}
      </div>

      ${renderMobileHostNightStepBody(state, step)}

      <div class="mobile-action-row">
        <button type="button" data-mobile-intent="PREVIOUS_NIGHT_STEP" ${canGoPrevious ? "" : "disabled"}>上一步</button>
        <button type="button" data-mobile-intent="SKIP_NIGHT_STEP" ${stepDone || isReady ? "disabled" : ""}>跳過</button>
        <button type="button" data-mobile-intent="NEXT_NIGHT_STEP" class="primary cta-next-phase" ${nextDisabled}>${escapeHtml(nextLabel)}</button>
      </div>
    </div>
  `;
}

function renderMobileHostNightStepBody(state, step) {
  if (step === NIGHT_STEPS.WOLF) {
    return renderMobileHostWolfStep(state);
  }

  if (step === NIGHT_STEPS.SEER) {
    return renderMobileHostSeerStep(state);
  }

  if (step === NIGHT_STEPS.WITCH) {
    return renderMobileHostWitchStep(state);
  }

  if (step === NIGHT_STEPS.READY) {
    return `
      <div class="mobile-host-step-box">
        <h4>夜晚已完成</h4>
        <p>夜晚行動已完成。請主持人按「天亮」，公布昨晚死亡情況。</p>
      </div>
    `;
  }

  return "";
}

function renderMobileHostWolfStep(state) {
  const targets = getWolfKillTargets();
  const selected = mobileDraft.wolfTargetId || (state.nightActions ? state.nightActions.wolfTargetId : null);
  const skipped = Boolean(state.nightActions && state.nightActions.wolfSkipped);

  return `
    <div class="mobile-host-step-box">
      <h4>狼人行動</h4>
      <p class="mobile-hint">${skipped ? "已選擇本晚不殺。" : "請狼人睜眼。狼人請選擇今晚襲擊目標。完成後進入預言家階段。"}</p>
      ${renderMobileTargetCards("SELECT_WOLF_TARGET", targets, selected, "選擇襲擊目標")}
      <button type="button" data-mobile-intent="SUBMIT_WOLF_TARGET" class="primary wide" ${targets.length === 0 ? "disabled" : ""}>確認狼人目標</button>
    </div>
  `;
}

function renderMobileHostSeerStep(state) {
  const seer = getSeerPlayer();
  const targets = getSeerCheckTargets();
  const selected = mobileDraft.seerTargetId || (state.nightActions ? state.nightActions.seerTargetId : null);
  const resultHtml = gameState.lastSeerResult
    ? `<div class="mobile-result-chip">查驗結果：${escapeHtml(gameState.lastSeerResult.targetPlayerName)} 是 ${escapeHtml(gameState.lastSeerResult.resultText)}</div>`
    : "";

  if (!seer || !seer.alive) {
    return `
      <div class="mobile-host-step-box">
        <h4>預言家行動</h4>
        <p>場上沒有可行動的預言家，可跳過本步。</p>
      </div>
    `;
  }

  return `
    <div class="mobile-host-step-box">
      <h4>預言家行動</h4>
      <p class="mobile-hint">請預言家睜眼。預言家請選擇一位玩家查驗陣營。結果只給預言家，不公開。</p>
      ${renderMobileTargetCards("SELECT_SEER_TARGET", targets, selected, "選擇查驗目標")}
      ${resultHtml}
      <button type="button" data-mobile-intent="SUBMIT_SEER_TARGET" class="primary wide" ${targets.length === 0 ? "disabled" : ""}>確認查驗</button>
    </div>
  `;
}

function renderMobileHostWitchStep(state) {
  const witch = getWitchPlayer();

  if (!witch || !witch.alive) {
    return `
      <div class="mobile-host-step-box">
        <h4>女巫行動</h4>
        <p>場上沒有可行動的女巫，可跳過本步。</p>
      </div>
    `;
  }

  return `
    <div class="mobile-host-step-box">
      <h4>女巫行動</h4>
      <p class="mobile-hint">請女巫睜眼。女巫可以選擇是否使用解藥與毒藥。標準規則下，女巫同一夜不可同時救人與毒人。</p>
      ${renderMobileWitchActionInner(state)}
    </div>
  `;
}

function renderMobileWolfActionCard(state) {
  const targets = getWolfKillTargets();
  const selected = mobileDraft.wolfTargetId || (state.nightActions ? state.nightActions.wolfTargetId : null);

  return `
    <div class="mobile-main-card night wolf-action">
      <div class="mobile-hero-icon">🐺</div>
      <h3>你是狼人</h3>
      <p>選擇今晚要襲擊的目標。</p>
      ${renderMobileTargetCards("SELECT_WOLF_TARGET", targets, selected, "選擇襲擊目標")}
      <button type="button" data-mobile-intent="SUBMIT_WOLF_TARGET" class="primary wide">確認襲擊</button>
    </div>
  `;
}

function renderMobileSeerActionCard(state) {
  const targets = state.players.filter((player) => player.alive && player.id !== localClient.playerId);
  const selected = mobileDraft.seerTargetId || (state.nightActions ? state.nightActions.seerTargetId : null);
  const resultHtml = state.lastSeerResult
    ? `<div class="mobile-result-chip">查驗結果：${escapeHtml(state.lastSeerResult.targetPlayerName)} 是 ${escapeHtml(state.lastSeerResult.resultText)}</div>`
    : "";

  return `
    <div class="mobile-main-card night seer-action">
      <div class="mobile-hero-icon">🔮</div>
      <h3>你是預言家</h3>
      <p>選擇一位玩家查驗陣營。</p>
      ${renderMobileTargetCards("SELECT_SEER_TARGET", targets, selected, "選擇查驗目標")}
      ${resultHtml}
      <button type="button" data-mobile-intent="SUBMIT_SEER_TARGET" class="primary wide">確認查驗</button>
    </div>
  `;
}

function renderMobileWitchActionCard(state) {
  return `
    <div class="mobile-main-card night witch-action">
      <div class="mobile-hero-icon">🧪</div>
      <h3>你是女巫</h3>
      ${renderMobileWitchActionInner(state)}
    </div>
  `;
}

function renderMobileWitchActionInner(state) {
  const wolfTarget = state.nightActions && state.nightActions.wolfTargetId
    ? getPlayerByIdFromState(state, state.nightActions.wolfTargetId)
    : null;
  const poisonTargets = localClient.isHost
    ? getWitchPoisonTargets()
    : state.players.filter((player) => player.alive && player.id !== localClient.playerId);

  const saveSelected = mobileDraft.witchSaveTargetId || (state.nightActions ? state.nightActions.witchSaveTargetId : "");
  const poisonSelected = mobileDraft.witchPoisonTargetId || (state.nightActions ? state.nightActions.witchPoisonTargetId : "");
  const saveDisabled = !wolfTarget || !state.witchState.hasAntidote;

  const saveCardsHtml = `
    <div class="mobile-field">
      <span>是否使用解藥</span>
      <div class="target-card-grid">
        <button type="button" class="target-card-btn${!saveSelected ? ' selected' : ''}" data-mobile-intent="SELECT_WITCH_SAVE" data-payload='{"targetId":""}' ${saveDisabled ? 'disabled' : ''}>
          <span class="target-card-name">不使用解藥</span>
          <span class="target-card-sub">保留或不需要</span>
        </button>
        ${wolfTarget ? `
          <button type="button" class="target-card-btn${saveSelected === wolfTarget.id ? ' selected' : ''}" data-mobile-intent="SELECT_WITCH_SAVE" data-payload='{"targetId":"${wolfTarget.id}"}' ${saveDisabled ? 'disabled' : ''}>
            <span class="target-card-name">救 ${escapeHtml(wolfTarget.name)}</span>
            <span class="target-card-sub">今晚遇襲者</span>
          </button>
        ` : ''}
      </div>
    </div>
  `;

  return `
    <p>解藥：${state.witchState.hasAntidote ? "可用" : "已使用"}｜毒藥：${state.witchState.hasPoison ? "可用" : "已使用"}</p>
    <p class="mobile-hint" style="color: #f59e0b;">標準規則下，女巫同一夜不可同時使用解藥與毒藥。</p>
    <p class="mobile-hint">今晚遇襲：${wolfTarget ? escapeHtml(wolfTarget.name) : "目前沒有可見目標"}</p>

    ${saveCardsHtml}
    ${(() => {
      const poisonDisabled = !state.witchState.hasPoison;
      return `
        <div class="mobile-field">
          <span>選擇毒藥目標</span>
          <div class="target-card-grid">
            <button type="button" class="target-card-btn${!poisonSelected ? ' selected' : ''}" data-mobile-intent="SELECT_WITCH_POISON" data-payload='{"targetId":""}' ${poisonDisabled ? 'disabled' : ''}>
              <span class="target-card-name">不使用毒藥</span>
              <span class="target-card-sub">保留或不需要</span>
            </button>
            ${poisonTargets.map((player) => {
              const isSelected = String(player.id) === String(poisonSelected);
              const roleText = player.role ? player.role : "";
              const metaText = roleText ? `${player.alive ? "存活" : "死亡"}｜${roleText}` : `${player.alive ? "存活" : "死亡"}`;
              return `
                <button type="button" class="target-card-btn${isSelected ? ' selected' : ''}" data-mobile-intent="SELECT_WITCH_POISON" data-payload='{"targetId":"${player.id}"}' ${poisonDisabled ? 'disabled' : ''}>
                  <span class="target-card-name">${escapeHtml(player.name)}</span>
                  <span class="target-card-sub">${escapeHtml(metaText)}</span>
                </button>
              `;
            }).join("")}
          </div>
        </div>
      `;
    })()}

    <button type="button" data-mobile-intent="SUBMIT_WITCH_ACTION" class="primary wide">確認女巫行動</button>
  `;
}

function renderMobileTargetCards(intentType, targets, selectedId, label, disabled = false) {
  if (targets.length === 0) {
    return `<div class="mobile-result-chip muted">目前沒有可選目標</div>`;
  }

  const cardsHtml = targets.map((player) => {
    const isSelected = String(player.id) === String(selectedId);
    const selectedClass = isSelected ? " selected" : "";
    const roleText = player.role ? player.role : "";
    const isVoted = intentType === "SELECT_VOTE_VOTER" && Boolean(gameState.votes && gameState.votes[player.id]);
    const votedText = intentType === "SELECT_VOTE_VOTER" ? (isVoted ? "｜已投 ✓" : "｜待投") : "";
    const metaText = (roleText ? `${player.alive ? "存活" : "死亡"}｜${roleText}` : `${player.alive ? "存活" : "死亡"}`) + votedText;
    const cardDisabled = disabled || isVoted;

    return `
      <button
        type="button"
        class="target-card-btn${selectedClass}${isVoted ? " muted" : ""}"
        data-mobile-intent="${intentType}"
        data-payload='{"targetId": "${player.id}"}'
        ${cardDisabled ? "disabled" : ""}
      >
        <span class="target-card-name">${escapeHtml(player.name)}</span>
        <span class="target-card-sub">${escapeHtml(metaText)}</span>
      </button>
    `;
  }).join("");

  return `
    <div class="mobile-field">
      <span>${escapeHtml(label)}</span>
      <div class="target-card-grid">
        ${cardsHtml}
      </div>
    </div>
  `;
}

// [Legacy / Deprecated] v0.0.10 舊版手機端下拉選單渲染函式，v0.0.11 起全面改用 Target Cards，保留作為回溯兼容參考
function renderMobileTargetSelect(selectId, targets, selectedId, label, disabled = false) {
  if (targets.length === 0) {
    return `<div class="mobile-result-chip muted">目前沒有可選目標</div>`;
  }

  return `
    <label class="mobile-field">
      ${escapeHtml(label)}
      <select id="${selectId}" ${disabled ? "disabled" : ""}>
        <option value="">請選擇</option>
        ${targets
          .map((player) => {
            const selected = player.id === selectedId ? "selected" : "";
            return `<option value="${player.id}" ${selected}>${escapeHtml(player.name)}</option>`;
          })
          .join("")}
      </select>
    </label>
  `;
}

function renderMobileDayCard(state) {
  return `
    <div class="mobile-main-card day">
      <div class="mobile-hero-icon">☀️</div>
      <h3>天亮了</h3>
      <p>天亮了。請公布昨晚死亡玩家。討論結束後，按「開始投票」。</p>
      ${localClient.isHost ? `<button type="button" data-mobile-intent="NEXT_PHASE" class="primary wide cta-next-phase">開始投票</button>` : ""}
    </div>
  `;
}

function renderMobileVoteCard(state) {
  const viewer = getViewerPlayerFromState(state);
  const rawVoters = localClient.isHost ? getVotersFromState(state) : (viewer && viewer.alive ? [viewer] : []);
  const voters = [...rawVoters].sort((a, b) => {
    const aVoted = Boolean(state.votes && state.votes[a.id]);
    const bVoted = Boolean(state.votes && state.votes[b.id]);
    if (aVoted === bVoted) return 0;
    return aVoted ? 1 : -1;
  });
  const defaultVoterId = localClient.isHost ? (voters[0] ? voters[0].id : "") : (viewer ? viewer.id : "");
  const activeVoterId = mobileDraft.voteVoterId || defaultVoterId;
  const targets = activeVoterId ? getVoteTargetsFromState(state, activeVoterId) : getAlivePlayersFromState(state);

  const progress = getVoteProgressFromState(state);
  const progressBadgeHtml = `<span class="mobile-vote-status ${progress.votedCount >= progress.totalCount ? 'done' : 'pending'}">已投 ${progress.votedCount} / ${progress.totalCount}</span>`;

  const voterSelectionHtml = localClient.isHost
    ? renderMobileTargetCards("SELECT_VOTE_VOTER", voters, activeVoterId, "1. 選擇投票者 (誰在投票)")
    : `<div class="mobile-result-chip">投票者：${viewer ? escapeHtml(viewer.name) : "未綁定"}</div>`;

  const targetSelectionHtml = renderMobileTargetCards("SELECT_VOTE_TARGET", targets, mobileDraft.voteTargetId, `2. 選擇被投票者 (${activeVoterId ? '投給誰' : '請先選投票者'})`);

  return `
    <div class="mobile-main-card vote">
      ${progressBadgeHtml}
      <div class="mobile-hero-icon">🗳️</div>
      <h3>投票放逐</h3>
      <p>請依序選擇投票者與被投票者。所有存活玩家都投票後，才可結算。</p>

      ${voterSelectionHtml}
      ${targetSelectionHtml}

      <div class="mobile-action-row">
        <button type="button" data-mobile-intent="SUBMIT_VOTE" class="primary">送出投票</button>
        ${localClient.isHost ? `
          <button type="button" data-mobile-intent="AUTO_FILL_VOTES">隨機補完</button>
          <button type="button" data-mobile-intent="RESOLVE_VOTE" class="danger">結算投票</button>
        ` : ""}
      </div>
    </div>
  `;
}

function renderMobileVoteResultCard(state) {
  if (!state.lastVoteResult) {
    return `
      <div class="mobile-main-card">
        <div class="mobile-hero-icon">🗳️</div>
        <h3>尚無投票結果</h3>
        <p>等待投票結算。</p>
      </div>
    `;
  }

  const result = state.lastVoteResult;
  const resultText = result.isTie ? "平票，無人出局" : `${result.exiledPlayerName} 被放逐`;

  return `
    <div class="mobile-main-card vote-result">
      <div class="mobile-hero-icon">🗳️</div>
      <h3>${escapeHtml(resultText)}</h3>
      <p>請確認放逐結果。若尚未分出勝負，進入下一夜。若已分出勝負，進入遊戲結束。</p>
      ${localClient.isHost ? `<button type="button" data-mobile-intent="NEXT_PHASE" class="primary wide cta-next-phase">進入下一階段</button>` : ""}
    </div>
  `;
}

function renderMobileGameOverCard(state) {
  return `
    <div class="mobile-main-card game-over">
      <div class="mobile-hero-icon">🏆</div>
      <h3>${escapeHtml(getWinnerTitle(state.winner))}</h3>
      <p>遊戲結束，所有身分已公開。</p>
      ${localClient.isHost ? `<button type="button" data-mobile-intent="RESET_GAME" class="wide">重新開始</button>` : ""}
    </div>
  `;
}

// v0.0.11.3：建立公開資訊過濾器，嚴禁角色、狼刀、查驗與女巫用藥外洩
function getPublicDisplayState(state = gameState) {
  return {
    phase: state.phase,
    phaseLabel: PHASE_LABELS[state.phase] || state.phase,
    dayNumber: state.dayNumber,
    started: state.started,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      alive: p.alive
    })),
    lastNightPublicResult: state.lastNightResult ? {
      dayNumber: state.lastNightResult.dayNumber,
      reason: state.lastNightResult.reason,
      deaths: (state.lastNightResult.deaths || []).map((d) => ({
        playerId: d.playerId,
        playerName: d.playerName
      }))
    } : null,
    voteProgress: getVoteProgressFromState(state),
    votePublicResult: state.lastVoteResult ? {
      exiledPlayerId: state.lastVoteResult.exiledPlayerId,
      exiledPlayerName: state.lastVoteResult.exiledPlayerName,
      isTie: state.lastVoteResult.isTie,
      voteCounts: state.lastVoteResult.voteCounts || {}
    } : null,
    winner: state.winner ? {
      winningTeam: state.winner.winningTeam || state.winner,
      reasonText: state.winner.reasonText || ""
    } : null,
    publicDeathLog: (state.deathLog || []).map((log) => ({
      dayNumber: log.dayNumber,
      phase: log.phase,
      playerName: log.playerName,
      publicReason: log.reason === "vote" ? "投票放逐" : "夜晚死亡"
    }))
  };
}

// v0.0.11.3：實作公開展示看板渲染模組
function renderPublicDisplay(state = gameState) {
  const shell = document.querySelector("#publicDisplayShell");
  if (!shell) return;

  const publicState = getPublicDisplayState(state);

  if (!publicState.started) {
    shell.innerHTML = `
      <div class="public-display-header">
        <div>
          <h2>狼人殺｜公開實況看板</h2>
          <p style="margin: 6px 0 0; opacity: 0.8;">Public Display Prototype v0.0.11.3</p>
        </div>
        <div class="public-display-badge">等待遊戲開始</div>
      </div>
      <div class="public-announcement-box">
        <h3>即將開局</h3>
        <p>主持人正在設定玩家名單與分配身分，請稍候...</p>
      </div>
    `;
    return;
  }

  const headerHtml = `
    <div class="public-display-header">
      <div>
        <h2>狼人殺｜第 ${publicState.dayNumber} 天</h2>
        <p style="margin: 6px 0 0; opacity: 0.8;">${publicState.phaseLabel}</p>
      </div>
      <div class="public-display-badge">${publicState.phaseLabel}</div>
    </div>
  `;

  const playersGridHtml = `
    <div class="public-display-grid">
      ${publicState.players.map((p, idx) => `
        <div class="public-player-card ${p.alive ? 'alive' : 'dead'}">
          <div class="public-player-num">${idx + 1}</div>
          <div class="public-player-name">${escapeHtml(p.name)}</div>
          <div class="public-player-status">${p.alive ? '存活' : '死亡'}</div>
        </div>
      `).join("")}
    </div>
  `;

  let announcementHtml = "";

  if (publicState.winner) {
    const wTitle = getWinnerTitle(publicState.winner.winningTeam || publicState.winner);
    announcementHtml = `
      <div class="public-winner-box">
        <h2>🏆 ${escapeHtml(wTitle)}</h2>
        <p style="font-size: 1.2rem; margin-top: 10px;">本局結束！感謝所有玩家參與。</p>
      </div>
    `;
  } else if (publicState.phase === PHASES.VOTE_RESULT && publicState.votePublicResult) {
    const res = publicState.votePublicResult;
    const resultText = res.isTie ? "平票，本輪無人出局！" : `投票放逐結果：${escapeHtml(res.exiledPlayerName)} 被放逐！`;
    const voteCountsHtml = Object.entries(res.voteCounts || {}).map(([pid, count]) => {
      const p = publicState.players.find((pl) => pl.id === pid);
      return `<li class="public-vote-item">${p ? escapeHtml(p.name) : '未知'}：${count} 票</li>`;
    }).join("");

    announcementHtml = `
      <div class="public-announcement-box" style="border-color: #38bdf8; background: linear-gradient(135deg, rgba(56, 189, 248, 0.15), rgba(15, 23, 42, 0.6));">
        <h3>🗳️ ${resultText}</h3>
        <ul class="public-vote-list" style="justify-content: center; margin-top: 16px;">
          ${voteCountsHtml}
        </ul>
      </div>
    `;
  } else if (publicState.phase === PHASES.VOTE) {
    const prog = publicState.voteProgress;
    announcementHtml = `
      <div class="public-vote-box" style="text-align: center;">
        <h3>🗳️ 投票進行中</h3>
        <div class="public-vote-progress">已投票：${prog.votedCount} / ${prog.totalCount} 人</div>
        <p style="opacity: 0.8; margin: 0;">請玩家依序完成投票。為保護隱私，公開看板不顯示票型動態。</p>
      </div>
    `;
  } else if (publicState.phase === PHASES.DAY_DISCUSSION && publicState.lastNightPublicResult) {
    const nRes = publicState.lastNightPublicResult;
    if (nRes.deaths && nRes.deaths.length > 0) {
      const deadNames = nRes.deaths.map((d) => escapeHtml(d.playerName)).join("、");
      announcementHtml = `
        <div class="public-announcement-box" style="border-color: #ef4444; background: linear-gradient(135deg, rgba(239, 68, 68, 0.2), rgba(15, 23, 42, 0.6));">
          <h3 style="color: #f87171;">⚠️ 昨晚結果公布</h3>
          <p style="font-size: 1.3rem; font-weight: 800;">昨晚死亡的玩家：${deadNames}</p>
          <p style="font-size: 0.95rem; opacity: 0.7; margin-top: 8px;">標準公開規則不顯示死因與救人細節</p>
        </div>
      `;
    } else {
      announcementHtml = `
        <div class="public-announcement-box" style="border-color: #10b981; background: linear-gradient(135deg, rgba(16, 185, 129, 0.2), rgba(15, 23, 42, 0.6));">
          <h3 style="color: #34d399;">🌙 昨晚是平安夜！</h3>
          <p style="font-size: 1.3rem; font-weight: 800;">昨晚沒有任何玩家死亡。</p>
        </div>
      `;
    }
  } else if (publicState.phase === PHASES.NIGHT) {
    announcementHtml = `
      <div class="public-announcement-box" style="border-color: #818cf8; background: linear-gradient(135deg, rgba(99, 102, 241, 0.2), rgba(15, 23, 42, 0.6));">
        <h3 style="color: #a5b4fc;">🌙 夜晚降臨，請所有人閉眼</h3>
        <p>主持人正依序引導神職與狼人進行夜晚行動，請保持安靜...</p>
      </div>
    `;
  }

  shell.innerHTML = headerHtml + announcementHtml + playersGridHtml;
}

function renderAll() {
  lastConsistencyReport = checkSystemConsistency();

  const renderState = getRenderState();

  const publicShell = document.querySelector("#publicDisplayShell");
  const streamSafeHostShell = document.querySelector("#streamSafeHostShell");
  const mobileShell = document.querySelector("#mobileGameShell");
  const legacyContainer = document.querySelector("#legacyPanelsContainer");
  const devSection = document.querySelector("#devModeSection");
  const heroHeader = document.querySelector("header.hero");

  if (VIEW_MODE === "display") {
    if (publicShell) publicShell.style.display = "";
    if (streamSafeHostShell) streamSafeHostShell.style.display = "none";
    if (mobileShell) mobileShell.style.display = "none";
    if (legacyContainer) legacyContainer.style.display = "none";
    if (devSection) devSection.style.display = "none";
    if (heroHeader) heroHeader.style.display = "none";

    renderPublicDisplay(renderState);
    return;
  }

  // 預設一頁式主持視角 (view=host 或無參數)
  if (publicShell) publicShell.style.display = "none";
  if (streamSafeHostShell) streamSafeHostShell.style.display = "";
  if (mobileShell) mobileShell.style.display = "none";
  if (legacyContainer) legacyContainer.style.display = "none";
  if (heroHeader) heroHeader.style.display = "";

  if (devSection) {
    devSection.style.display = DEV_MODE ? "" : "none";
  }

  // 渲染一頁式主持介面的上下兩大核心區塊
  renderPublicBattleBoard(renderState);
  renderSimpleHostControls(renderState);

  // 繼續執行舊版與相容渲染，確保 DOM 狀態同步且不拋出錯誤
  renderClientShell(renderState);
  renderMobileGameUI(renderState);
  renderPlayers(renderState);
  renderPhase(renderState);

  if (localClient.isHost) {
    renderHostGuide(renderState);
    renderControls(renderState);
    renderHostPanel(renderState);
  }

  renderMessage(renderState);
  renderResults(renderState);
  renderVotePanel(renderState);
  renderVoteResult(renderState);
  renderDeathLog(renderState);
  renderNightActionPanel(renderState);
  renderMorningAnnouncement(renderState);
  renderDevPanel(renderState);

  bindMobileDirectActions();
}

// v0.0.11.3.1 新增：一頁式上方 — 公開戰況板 (Public Battle Board)
// 嚴格套用 getPublicDisplayState，保證 100% 零隱私外洩
function renderPublicBattleBoard(state = gameState) {
  const board = document.querySelector("#publicBattleBoard");
  if (!board) return;

  const publicState = getPublicDisplayState(state);

  if (!publicState.started) {
    board.innerHTML = `
      <div class="public-display-header">
        <div>
          <h2>🐺 公開戰況板｜Public Battle Board</h2>
          <p style="margin: 6px 0 0; opacity: 0.8;">觀眾與旁觀者專屬・3秒看懂戰況（零隱私外洩）</p>
        </div>
        <div class="public-display-badge">等待遊戲開始</div>
      </div>
      <div class="public-announcement-box">
        <h3>即將開局</h3>
        <p>主持人（）正在設定玩家名單與分配身分，請稍候...</p>
      </div>
    `;
    return;
  }

  const headerHtml = `
    <div class="public-display-header">
      <div>
        <h2>🐺 公開戰況板｜第 ${publicState.dayNumber} 天</h2>
        <p style="margin: 6px 0 0; opacity: 0.8;">目前階段：${publicState.phaseLabel}</p>
      </div>
      <div class="public-display-badge">${publicState.phaseLabel}</div>
    </div>
  `;

  const playersGridHtml = `
    <div class="public-display-grid">
      ${publicState.players.map((p, idx) => `
        <div class="public-player-card ${p.alive ? 'alive' : 'dead'}">
          <div class="public-player-num">${idx + 1}</div>
          <div class="public-player-name">${escapeHtml(p.name)}</div>
          <div class="public-player-status">${p.alive ? '存活' : '死亡'}</div>
        </div>
      `).join("")}
    </div>
  `;

  let announcementHtml = "";

  if (publicState.winner) {
    const wTitle = getWinnerTitle(publicState.winner.winningTeam || publicState.winner);
    announcementHtml = `
      <div class="public-winner-box">
        <h2>🏆 ${escapeHtml(wTitle)}</h2>
        <p style="font-size: 1.2rem; margin-top: 10px;">本局結束！感謝所有玩家參與。</p>
      </div>
    `;
  } else if (publicState.phase === PHASES.VOTE_RESULT && publicState.votePublicResult) {
    const res = publicState.votePublicResult;
    const resultText = res.isTie ? "平票，本輪無人出局！" : `投票放逐結果：${escapeHtml(res.exiledPlayerName)} 被放逐！`;
    const voteCountsHtml = Object.entries(res.voteCounts || {}).map(([pid, count]) => {
      const p = publicState.players.find((pl) => pl.id === pid);
      return `<li class="public-vote-item">${p ? escapeHtml(p.name) : '未知'}：${count} 票</li>`;
    }).join("");

    announcementHtml = `
      <div class="public-announcement-box" style="border-color: #38bdf8; background: linear-gradient(135deg, rgba(56, 189, 248, 0.15), rgba(15, 23, 42, 0.6));">
        <h3>🗳️ ${resultText}</h3>
        <ul class="public-vote-list" style="justify-content: center; margin-top: 16px;">
          ${voteCountsHtml}
        </ul>
      </div>
    `;
  } else if (publicState.phase === PHASES.VOTE) {
    const prog = publicState.voteProgress;
    announcementHtml = `
      <div class="public-vote-box" style="text-align: center;">
        <h3>🗳️ 投票進行中</h3>
        <div class="public-vote-progress">已投票：${prog.votedCount} / ${prog.totalCount} 人</div>
        <p style="opacity: 0.8; margin: 0;">請玩家依序完成投票。為保護隱私，公開看板不顯示票型動態。</p>
      </div>
    `;
  } else if (publicState.phase === PHASES.DAY_DISCUSSION && publicState.lastNightPublicResult) {
    const nRes = publicState.lastNightPublicResult;
    if (nRes.deaths && nRes.deaths.length > 0) {
      const deadNames = nRes.deaths.map((d) => escapeHtml(d.playerName)).join("、");
      announcementHtml = `
        <div class="public-announcement-box" style="border-color: #ef4444; background: linear-gradient(135deg, rgba(239, 68, 68, 0.2), rgba(15, 23, 42, 0.6));">
          <h3 style="color: #f87171;">⚠️ 昨晚結果公布</h3>
          <p style="font-size: 1.3rem; font-weight: 800;">昨晚死亡的玩家：${deadNames}</p>
          <p style="font-size: 0.95rem; opacity: 0.7; margin-top: 8px;">標準公開規則不顯示死因與救人細節</p>
        </div>
      `;
    } else {
      announcementHtml = `
        <div class="public-announcement-box" style="border-color: #10b981; background: linear-gradient(135deg, rgba(16, 185, 129, 0.2), rgba(15, 23, 42, 0.6));">
          <h3 style="color: #34d399;">🌙 昨晚是平安夜！</h3>
          <p style="font-size: 1.3rem; font-weight: 800;">昨晚沒有任何玩家死亡。</p>
        </div>
      `;
    }
  } else if (publicState.phase === PHASES.NIGHT) {
    announcementHtml = `
      <div class="public-announcement-box" style="border-color: #818cf8; background: linear-gradient(135deg, rgba(99, 102, 241, 0.2), rgba(15, 23, 42, 0.6));">
        <h3 style="color: #a5b4fc;">🌙 夜晚降臨，請所有人閉眼</h3>
        <p>主持人正依序引導神職與狼人進行夜晚行動，請保持安靜...</p>
      </div>
    `;
  }

  board.innerHTML = headerHtml + announcementHtml + playersGridHtml;
}

// v0.0.11.3.1 新增：一頁式下方 — 簡化主持操作區 (Simple Host Controls)
// 具備 Stream-safe 直播安全遮罩功能，大按鈕、少選項、清晰步驟引導
function renderSimpleHostControls(state = gameState) {
  const controls = document.querySelector("#simpleHostControls");
  if (!controls) return;

  const headerHtml = `
    <div class="host-controls-header">
      <h2>🎛️ 簡化主持操作區｜Simple Host Controls</h2>
      <button type="button" id="toggleSecretBtn" class="secret-toggle-btn ${isSecretRevealed ? 'revealed' : ''}" onclick="toggleSecretReveal()">
        👁️ ${isSecretRevealed ? '隱藏隱私身分 (開台實況中)' : '顯示隱私身分 (點此短暫查看)'}
      </button>
    </div>
  `;

  let stepGuideHtml = "";
  if (state.phase === PHASES.WAITING) {
    stepGuideHtml = `
      <div class="host-step-guide">
        <div class="host-step-guide-icon">⏳</div>
        <div class="host-step-guide-content">
          <h4>步驟 1：準備玩家名單與開局</h4>
          <p>請在下方建立標準 6 / 8 / 10 人測試名單（可點選「快速 6 人」），確認無誤後點擊大按鈕「開始遊戲」。</p>
        </div>
      </div>
    `;
  } else if (state.phase === PHASES.ROLE_REVEAL) {
    stepGuideHtml = `
      <div class="host-step-guide">
        <div class="host-step-guide-icon">🎭</div>
        <div class="host-step-guide-content">
          <h4>步驟 2：確認身分分配</h4>
          <p>系統已完成角色分配！請主持人確認所有玩家已完好就位後，點擊「進入夜晚」。</p>
        </div>
      </div>
    `;
  } else if (state.phase === PHASES.NIGHT) {
    const stepLabel = NIGHT_STEP_LABELS[state.nightActions.nightStep] || "";
    stepGuideHtml = `
      <div class="host-step-guide">
        <div class="host-step-guide-icon">🌙</div>
        <div class="host-step-guide-content">
          <h4>步驟 3：夜晚行動引導 - 【${stepLabel}】</h4>
          <p>請依序叫醒神職與狼人。請在下方卡片點選行動目標，或點擊「確認 / 跳過」完成當前步驟。</p>
        </div>
      </div>
    `;
  } else if (state.phase === PHASES.DAY_DISCUSSION) {
    stepGuideHtml = `
      <div class="host-step-guide">
        <div class="host-step-guide-icon">☀️</div>
        <div class="host-step-guide-content">
          <h4>步驟 4：白天討論與發言</h4>
          <p>昨晚死亡結果已公布在上方公開戰況板！請讓活人玩家進行自由討論，討論結束後點擊「進入投票」。</p>
        </div>
      </div>
    `;
  } else if (state.phase === PHASES.VOTE) {
    stepGuideHtml = `
      <div class="host-step-guide">
        <div class="host-step-guide-icon">🗳️</div>
        <div class="host-step-guide-content">
          <h4>步驟 5：投票階段</h4>
          <p>請依序為存活玩家登記投票目標，也可點擊「自動填入未投者」快速模擬，最後點擊「結算投票」。</p>
        </div>
      </div>
    `;
  } else if (state.phase === PHASES.VOTE_RESULT) {
    stepGuideHtml = `
      <div class="host-step-guide">
        <div class="host-step-guide-icon">⚖️</div>
        <div class="host-step-guide-content">
          <h4>步驟 6：放逐結果宣告</h4>
          <p>投票已結算！放逐名單已同步至上方公開看板。若尚未判定勝負，請點擊「進入下一夜」。</p>
        </div>
      </div>
    `;
  } else if (state.phase === PHASES.GAME_OVER) {
    stepGuideHtml = `
      <div class="host-step-guide">
        <div class="host-step-guide-icon">🏆</div>
        <div class="host-step-guide-content">
          <h4>步驟 7：遊戲結束與覆盤</h4>
          <p>勝負已分！可在上方查看獲勝陣營，也可開啟「顯示隱私身分」進行完整覆盤。若要新開一局請按「重新開始」。</p>
        </div>
      </div>
    `;
  }

  let secretBoxHtml = "";
  if (state.started) {
    if (!isSecretRevealed) {
      secretBoxHtml = `
        <div class="stream-safe-secret-box masked">
          <div class="secret-mask-prompt">
            <span>🔒 玩家角色與夜晚行動情報已為「直播安全」自動遮蔽</span>
            <button type="button" onclick="toggleSecretReveal()">👁️ 點此短暫查看隱私身分與情報</button>
          </div>
        </div>
      `;
    } else {
      const rolesHtml = state.players.map((p) => `
        <div class="secret-role-item ${p.alive ? '' : 'is-dead'}">
          <strong>${escapeHtml(p.name)}</strong>
          <span class="mobile-role-chip ${getRoleClass(p.role)}">${escapeHtml(p.role)}</span>
        </div>
      `).join("");

      let nightSummaryHtml = "";
      if (state.lastNightResult) {
        const nr = state.lastNightResult;
        nightSummaryHtml = `
          <div style="margin-top: 14px; padding-top: 14px; border-top: 1px solid rgba(255,255,255,0.1); font-size: 0.95rem; color: #cbd5e1;">
            <div>🐺 狼人襲擊目標：${nr.wolfTargetName || '無 / 放棄'}</div>
            <div>🔮 預言家查驗：${nr.seerTargetName ? `${nr.seerTargetName} (${nr.seerResult === 'wolf' ? '狼人' : '好人'})` : '無 / 放棄'}</div>
            <div>🧪 女巫使用解藥：${nr.savedPlayerName || '否'} ｜ 使用毒藥：${nr.poisonedPlayerName || '否'}</div>
          </div>
        `;
      }

      secretBoxHtml = `
        <div class="stream-safe-secret-box revealed">
          <span class="secret-warning-badge">⚠️ 直播安全警語：目前正在顯示玩家秘密身分與情報！</span>
          <div class="secret-roles-grid">
            ${rolesHtml}
          </div>
          ${nightSummaryHtml}
        </div>
      `;
    }
  }

  const actionCardHtml = renderMobileMainCard(state);

  const seatCardsHtml = renderStreamSafeSeatCards(state);

  controls.innerHTML = `
    ${headerHtml}
    ${stepGuideHtml}
    ${secretBoxHtml}
    <div class="host-action-container">
      ${actionCardHtml}
      <div class="mobile-seat-section">
        <div class="mobile-section-heading">
          <span>玩家座位狀態</span>
          <small>${state.players.length} 人</small>
        </div>
        <div class="mobile-seat-grid">
          ${seatCardsHtml}
        </div>
      </div>
    </div>
  `;
}

// v0.0.11.3.1 新增：防劇透座位卡片渲染
function renderStreamSafeSeatCards(state) {
  if (state.players.length === 0) {
    return `<div class="mobile-empty-seat">尚未加入玩家</div>`;
  }

  return state.players
    .map((player, index) => {
      const deadClass = player.alive ? "" : "is-dead";
      const roleText = !state.started ? "準備中" : (!isSecretRevealed ? "🔒 隱藏" : (player.role || "未公開"));
      const initial = player.name ? player.name.trim().slice(0, 1) : "?";

      return `
        <div class="mobile-seat-card ${deadClass}">
          <div class="mobile-avatar">${escapeHtml(initial)}</div>
          <div class="mobile-seat-name">${escapeHtml(player.name)}</div>
          <div class="mobile-seat-meta">
            <span>${player.alive ? "存活" : "死亡"}</span>
            <span>${escapeHtml(roleText)}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

// 顯示玩家列表
function renderPlayers(state) {
  playerCountBadge.textContent = `${state.players.length} 人`;

  if (state.players.length === 0) {
    playerList.className = "player-list empty";
    playerList.innerHTML = "<li>還沒有玩家，先新增幾位吧。</li>";
    return;
  }

  playerList.className = "player-list";

  playerList.innerHTML = state.players
    .map((player, index) => {
      const aliveText = player.alive ? "存活" : "死亡";
      const teamText = player.team ? `陣營：${formatTeamName(player.team)}` : "陣營：未公開";
      const deleteDisabled = state.started || !localClient.isHost ? "disabled" : "";
      const deadClass = player.alive ? "" : "dead";

      return `
        <li class="player-item ${deadClass}">
          <span class="player-number">${index + 1}</span>
          <span class="player-name">
            ${escapeHtml(player.name)}
            <span class="player-meta">
              <span>${aliveText}</span>
              <span>${teamText}</span>
            </span>
          </span>
          ${localClient.isHost ? `<button class="small danger" type="button" data-remove-id="${player.id}" ${deleteDisabled}>刪除</button>` : ""}
        </li>
      `;
    })
    .join("");
}

// 顯示遊戲階段
function renderPhase(state) {
  phaseBadge.textContent = PHASE_LABELS[state.phase];
  dayNumberText.textContent = `目前天數：第 ${state.dayNumber} 天`;

  let description = PHASE_DESCRIPTIONS[state.phase];

  if (state.phase === PHASES.VOTE_RESULT && state.winner) {
    description += ` ${getWinnerTitle(state.winner)} 下一階段會進入遊戲結束。`;
  }

  if (state.phase === PHASES.GAME_OVER && state.winner) {
    description += ` ${getWinnerTitle(state.winner)}`;
  }

  phaseDescription.textContent = description;
  document.body.dataset.phase = state.phase;
}

// 顯示按鈕狀態
function renderControls(state) {
  playerNameInput.disabled = state.started;
  addPlayerButton.disabled = state.started;
  fillTestPlayersButton.disabled = state.started;
  startGameButton.disabled = state.started;

  const canStart = !state.started && getRoleConfigByPlayerCount(state.players.length);
  startGameButton.disabled = !canStart;

  const canGoNext =
    state.started &&
    state.phase !== PHASES.WAITING &&
    state.phase !== PHASES.VOTE &&
    state.phase !== PHASES.GAME_OVER;

  nextPhaseButton.disabled = !canGoNext;
}

// 顯示訊息

function renderMessage(state = gameState) {
  messageBox.textContent = state.message;

  if (state.messageType === "error") {
    messageBox.className = "message error";
    return;
  }

  if (state.messageType === "success") {
    messageBox.className = "message success";
    return;
  }

  messageBox.className = "message";
}

// 顯示身分結果
function renderResults(state) {
  const hasAllRoles =
    state.players.length > 0 &&
    state.players.some((player) => player.role);

  if (!hasAllRoles) {
    resultArea.className = "result-area empty";
    resultArea.textContent = "還沒有結果。新增 6～10 位玩家後，按「開始遊戲」。";
    return;
  }

  const winnerHtml = renderWinnerCardHtml(state);

  resultArea.className = "result-area";

  resultArea.innerHTML =
    winnerHtml +
    state.players
      .map((player, index) => {
        const deadClass = player.alive ? "" : "dead";

        return `
          <div class="result-item ${deadClass}">
            <span class="player-number">${index + 1}</span>
            <span class="player-name">
              ${escapeHtml(player.name)}
              <span class="player-meta">
                <span>${player.alive ? "存活" : "死亡"}</span>
                <span>陣營：${player.team ? formatTeamName(player.team) : "未公開"}</span>
              </span>
            </span>
            <span class="role ${getRoleClass(player.role)}">${player.role || "未公開"}</span>
          </div>
        `;
      })
      .join("");
}

// 顯示主持 / 測試操作面板
function renderHostPanel(state) {
  if (!state.started) {
    hostPanelArea.className = "host-panel-area empty";
    hostPanelArea.textContent = "遊戲開始後，這裡可以手動標記死亡或復活玩家。";
    return;
  }

  hostPanelArea.className = "host-panel-area";

  hostPanelArea.innerHTML = `
    <p class="hint">這是單機測試用後台。玩家列表只看狀態，這裡才修改狀態。</p>
    <ul class="host-list">
      ${state.players
        .map((player, index) => {
          const deadClass = player.alive ? "" : "dead";
          const actionButton = player.alive
            ? `<button class="small danger" type="button" data-mark-dead-id="${player.id}">標記死亡</button>`
            : `<button class="small success" type="button" data-revive-id="${player.id}">復活</button>`;

          return `
            <li class="host-item ${deadClass}">
              <span class="player-number">${index + 1}</span>
              <span class="player-name">
                ${escapeHtml(player.name)}
                <span class="player-meta">
                  <span>${player.alive ? "存活" : "死亡"}</span>
                  <span>${player.role || "未分配角色"}</span>
                </span>
              </span>
              ${actionButton}
            </li>
          `;
        })
        .join("")}
    </ul>
  `;
}

// 顯示投票面板
function renderVotePanel(state) {
  const progress = getVoteProgressFromState(state);

  if (!state.started) {
    voteProgressBadge.textContent = "未開始";
    voteProgressBadge.className = "badge muted";
    votePanelArea.className = "vote-panel-area empty";
    votePanelArea.textContent = "遊戲開始並進入投票階段後，這裡會開放投票操作。";
    return;
  }

  voteProgressBadge.textContent = `${progress.votedCount} / ${progress.totalCount} 已投`;
  voteProgressBadge.className =
    progress.votedCount === progress.totalCount && progress.totalCount > 0
      ? "badge success"
      : "badge muted";

  if (state.phase !== PHASES.VOTE) {
    votePanelArea.className = "vote-panel-area empty";
    votePanelArea.innerHTML = `
      <p>目前不是投票階段。</p>
      <p class="hint">進入投票階段後，這裡會開放「選擇投票者 → 選擇目標 → 送出投票」。</p>
    `;
    return;
  }

  const allVoters = getVotersFromState(state);
  const voters = [...allVoters].sort((a, b) => {
    const aVoted = Boolean(state.votes && state.votes[a.id]);
    const bVoted = Boolean(state.votes && state.votes[b.id]);
    if (aVoted === bVoted) return 0;
    return aVoted ? 1 : -1;
  });

  if (voters.length <= 1) {
    votePanelArea.className = "vote-panel-area empty";
    votePanelArea.textContent = "目前存活玩家不足，無法進行投票。";
    return;
  }

  votePanelArea.className = "vote-panel-area";
  votePanelArea.innerHTML = `
    <div class="vote-summary">
      <p><strong>投票進度：</strong>${progress.votedCount} / ${progress.totalCount} 人已投票</p>
      <p class="hint">單機測試版會顯示誰投給誰。正式多人版可再依需求隱藏或公開。</p>
    </div>

    <div class="rule-note">
      <strong>平票規則：</strong>目前版本平票會判定為「無人出局」，顯示投票結果後可進入下一夜。
    </div>

    <div class="vote-form">
      <div class="vote-grid">
        <div class="field">
          <label for="voterSelect">選擇投票者</label>
          <select id="voterSelect">
            <option value="">請選擇投票者</option>
            ${voters
              .map((player) => {
                const alreadyVoted = Boolean(state.votes[player.id]);
                const disabled = alreadyVoted ? "disabled" : "";
                const label = alreadyVoted ? `${player.name}（已投）` : player.name;

                return `<option value="${player.id}" ${disabled}>${escapeHtml(label)}</option>`;
              })
              .join("")}
          </select>
        </div>

        <div class="field">
          <label for="targetSelect">選擇被投票者</label>
          <select id="targetSelect" disabled>
            <option value="">請先選擇投票者</option>
          </select>
        </div>
      </div>

      <div class="vote-actions">
        <button id="submitVoteButton" type="button" class="primary">送出投票</button>
        <button id="resolveVoteButton" type="button">結算投票</button>
      </div>

      <div class="vote-sub-actions">
        <button id="autoFillVotesButton" type="button">隨機補完剩下票</button>
      </div>
    </div>

    ${renderCurrentVotesHtml(state)}
  `;
}

// 產生目前投票列表 HTML
function renderCurrentVotesHtml(state) {
  const voteEntries = Object.entries(state.votes || {});

  if (voteEntries.length === 0) {
    return `
      <div class="vote-summary">
        <p>目前尚無玩家投票。</p>
      </div>
    `;
  }

  return `
    <div class="vote-summary">
      <h3>目前投票紀錄</h3>
      <ul class="vote-list">
        ${voteEntries
          .map(([voterId, targetId]) => {
            const voter = getPlayerById(voterId);
            const target = getPlayerById(targetId);

            return `
              <li class="vote-item">
                <span class="player-number">票</span>
                <span class="player-name">
                  ${escapeHtml(voter ? voter.name : "未知玩家")}
                  <span class="player-meta">投給 ${escapeHtml(target ? target.name : "未知玩家")}</span>
                </span>
                <span class="badge muted">已投</span>
              </li>
            `;
          })
          .join("")}
      </ul>
    </div>
  `;
}

// 更新被投票者下拉選單
function updateVoteTargetOptions(voterId) {
  const targetSelect = document.querySelector("#targetSelect");

  if (!targetSelect) {
    return;
  }

  if (!voterId) {
    targetSelect.disabled = true;
    targetSelect.innerHTML = '<option value="">請先選擇投票者</option>';
    return;
  }

  const targets = getVoteTargets(voterId);
  targetSelect.disabled = false;
  targetSelect.innerHTML = `
    <option value="">請選擇要投給誰</option>
    ${targets
      .map((player) => {
        return `<option value="${player.id}">${escapeHtml(player.name)}</option>`;
      })
      .join("")}
  `;
}

// 顯示投票結果
function renderVoteResult(state) {
  if (!state.lastVoteResult) {
    voteResultArea.className = "vote-result-area empty";
    voteResultArea.textContent = "尚無投票結果。";
    return;
  }

  const result = state.lastVoteResult;
  const countEntries = Object.entries(result.voteCounts)
    .map(([playerId, count]) => {
      return {
        player: getPlayerByIdFromState(state, playerId),
        count
      };
    })
    .sort((a, b) => b.count - a.count);

  const resultText = result.isTie
    ? "平票，本輪無人出局。"
    : `${escapeHtml(result.exiledPlayerName)} 被放逐。`;

  const winnerText = renderWinnerCardHtml(state);

  voteResultArea.className = "vote-result-area";
  voteResultArea.innerHTML = `
    <div class="vote-summary">
      <p><strong>${resultText}</strong></p>
    </div>

    ${winnerText}

    <ul class="result-list">
      ${countEntries
        .map((entry, index) => {
          return `
            <li class="vote-result-item">
              <span class="player-number">${index + 1}</span>
              <span class="player-name">
                ${escapeHtml(entry.player ? entry.player.name : "未知玩家")}
                <span class="player-meta">得票數：${entry.count}</span>
              </span>
              <span class="badge muted">${entry.count} 票</span>
            </li>
          `;
        })
        .join("")}
    </ul>
  `;
}

// 顯示死亡紀錄
function renderDeathLog(state) {
  deathLogBadge.textContent = `${state.deathLog.length} 筆`;

  if (state.deathLog.length === 0) {
    deathLogArea.className = "death-log-area empty";
    deathLogArea.textContent = "尚無死亡紀錄。";
    return;
  }

  deathLogArea.className = "death-log-area";
  deathLogArea.innerHTML = `
    <ul class="death-list">
      ${state.deathLog
        .map((log, index) => {
          return `
            <li class="death-item">
              <span class="player-number">${index + 1}</span>
              <span class="player-name">
                ${escapeHtml(log.playerName)}
                <span class="player-meta">
                  <span>第 ${log.dayNumber} 天</span>
                  <span>${PHASE_LABELS[log.phase] || log.phase}</span>
                  <span>${formatDeathReason(log.reason)}</span>
                </span>
              </span>
              <span class="badge danger">死亡</span>
            </li>
          `;
        })
        .join("")}
    </ul>
  `;
}

// 顯示夜晚行動面板
function renderNightActionPanel(state) {
  if (!state.started) {
    nightActionBadge.textContent = "未開放";
    nightActionBadge.className = "badge muted";
    nightActionArea.className = "night-action-area empty";
    nightActionArea.textContent = "進入夜晚階段後，這裡會依序開放狼人、預言家、女巫行動。";
    return;
  }

  if (state.phase !== PHASES.NIGHT) {
    nightActionBadge.textContent = "非夜晚";
    nightActionBadge.className = "badge muted";
    nightActionArea.className = "night-action-area empty";
    nightActionArea.innerHTML = `
      <p>目前不是夜晚階段。</p>
      <p class="hint">進入夜晚後，這裡會依照真實主持順序開放：狼人 → 預言家 → 女巫 → 天亮。</p>
      <p class="hint">注意：預言家查驗結果是私密資訊，不會放進白天公告。</p>
    `;
    return;
  }

  const step = state.nightActions ? state.nightActions.nightStep : NIGHT_STEPS.WOLF;
  const viewerPlayer = getViewerPlayerFromState(state);

  if (!localClient.isHost && !viewerPlayer) {
    nightActionBadge.textContent = "玩家視角";
    nightActionBadge.className = "badge muted";
    nightActionArea.className = "night-action-area empty";
    nightActionArea.textContent = "目前沒有綁定玩家身分，無法顯示夜晚私人資訊。";
    return;
  }

  if (!localClient.isHost) {
    const viewerRole = viewerPlayer ? viewerPlayer.role : null;
    const canActNow =
      (step === NIGHT_STEPS.WOLF && viewerRole === "狼人") ||
      (step === NIGHT_STEPS.SEER && viewerRole === "預言家") ||
      (step === NIGHT_STEPS.WITCH && viewerRole === "女巫") ||
      step === NIGHT_STEPS.READY;

    if (!canActNow) {
      nightActionBadge.textContent = NIGHT_STEP_LABELS[step] || "夜晚";
      nightActionBadge.className = "badge muted";
      nightActionArea.className = "night-action-area empty";
      nightActionArea.innerHTML = `
        <p>目前是其他角色的夜晚行動。</p>
        <p class="hint">你的玩家視角不會顯示其他角色的夜晚資訊，請等待主持人推進流程。</p>
      `;
      return;
    }
  }
  const wolfTargets = localClient.isHost || (getViewerPlayerFromState(state) && getViewerPlayerFromState(state).role === "狼人") ? getWolfKillTargets() : [];
  const savedWolfTargetId = state.nightActions ? state.nightActions.wolfTargetId : null;
  const currentWolfTargetId = savedWolfTargetId || wolfKillDraftTargetId;
  const currentWolfTarget = currentWolfTargetId ? getPlayerByIdFromState(state, currentWolfTargetId) : null;

  const seer = state.players.find((player) => player.role === "預言家") || null;
  const seerTargets = localClient.isHost || (getViewerPlayerFromState(state) && getViewerPlayerFromState(state).role === "預言家") ? state.players.filter((player) => player.alive && player.id !== localClient.playerId) : [];
  const savedSeerTargetId = state.nightActions ? state.nightActions.seerTargetId : null;
  const currentSeerTargetId = savedSeerTargetId || seerCheckDraftTargetId;

  const witch = state.players.find((player) => player.role === "女巫") || null;
  const savedWitchSaveTargetId = state.nightActions ? state.nightActions.witchSaveTargetId : null;
  const savedWitchPoisonTargetId = state.nightActions ? state.nightActions.witchPoisonTargetId : null;
  const currentWitchSaveTargetId = savedWitchSaveTargetId || witchSaveDraftTargetId;
  const currentWitchPoisonTargetId = savedWitchPoisonTargetId || witchPoisonDraftTargetId;

  const stepDone = localClient.isHost ? isNightStepCompleted(step) : true;
  nightActionBadge.textContent = step === NIGHT_STEPS.READY ? "夜晚完成" : NIGHT_STEP_LABELS[step];
  nightActionBadge.className = stepDone ? "badge success" : "badge warning";

  let activeSectionHtml = "";

  if (step === NIGHT_STEPS.WOLF) {
    activeSectionHtml = `
      <div class="night-role-section active-night-step">
        <h3>第 1 步：狼人請睜眼</h3>
        <div class="night-action-summary">
          <p><strong>狼人擊殺目標：</strong>${state.nightActions && state.nightActions.wolfSkipped ? "已跳過，本晚不殺" : (currentWolfTarget ? escapeHtml(currentWolfTarget.name) : "尚未選擇")}</p>
          <p class="hint">請先處理狼人擊殺。完成後再進入預言家，不要讓所有角色同時操作。</p>
        </div>
        ${renderWolfActionControlsHtml(state, wolfTargets, currentWolfTargetId)}
        ${localClient.isHost ? renderNightStepControlsHtml(step) : ""}
      </div>
    `;
  }

  if (step === NIGHT_STEPS.SEER) {
    activeSectionHtml = `
      <div class="night-role-section active-night-step">
        <h3>第 2 步：預言家請睜眼</h3>
        <p class="hint">請預言家選擇一位玩家查驗。結果屬於私密資訊，不會進入白天公告。</p>
        ${renderSeerActionControlsHtml(state, seer, seerTargets, currentSeerTargetId)}
        ${renderSeerResultHtml(state)}
        ${localClient.isHost ? renderNightStepControlsHtml(step) : ""}
      </div>
    `;
  }

  if (step === NIGHT_STEPS.WITCH) {
    activeSectionHtml = `
      <div class="night-role-section active-night-step">
        <h3>第 3 步：女巫請睜眼</h3>
        <p class="hint">請女巫根據狼人擊殺結果決定是否用藥。標準規則：不可同夜救又毒。</p>
        ${renderWitchActionControlsHtml(state, witch, currentWitchSaveTargetId, currentWitchPoisonTargetId)}
        ${localClient.isHost ? renderNightStepControlsHtml(step) : ""}
      </div>
    `;
  }

  if (step === NIGHT_STEPS.READY) {
    activeSectionHtml = `
      <div class="night-role-section active-night-step">
        <h3>夜晚行動完成</h3>
        <div class="night-action-summary">
          <p>狼人、預言家、女巫的夜晚流程已完成。</p>
          <p>請按上方「進入下一階段」天亮，公布昨晚死亡結果。</p>
          <p class="hint">白天公告只會顯示死亡名單或平安夜，不會公開死因、女巫救人或預言家查驗。</p>
        </div>
        ${localClient.isHost ? renderNightStepControlsHtml(step) : ""}
      </div>
    `;
  }

  nightActionArea.className = "night-action-area";
  nightActionArea.innerHTML = `
    <div class="private-info-note">
      主持人模式採真實夜晚順序：狼人 → 預言家 → 女巫 → 天亮。單機測試版仍會在 DEV_MODE 顯示完整 gameState。
    </div>

    ${renderNightStepProgressHtml(step)}
    ${activeSectionHtml}
  `;
}

// 產生夜晚步驟進度列
function renderNightStepProgressHtml(currentStep) {
  return `
    <div class="night-step-progress">
      ${NIGHT_STEP_ORDER.map((step, index) => {
        const active = step === currentStep ? "active" : "";
        const done = NIGHT_STEP_ORDER.indexOf(currentStep) > index ? "done" : "";
        return `<span class="night-step-pill ${active} ${done}">${index + 1}. ${escapeHtml(NIGHT_STEP_LABELS[step])}</span>`;
      }).join("")}
    </div>
  `;
}

// 產生夜晚步驟控制按鈕
function renderNightStepControlsHtml(step) {
  const canGoPrevious = NIGHT_STEP_ORDER.indexOf(step) > 0;
  const canGoNext = step !== NIGHT_STEPS.READY;
  const stepDone = isNightStepCompleted(step);
  const nextText = step === NIGHT_STEPS.WOLF
    ? "下一步：預言家"
    : step === NIGHT_STEPS.SEER
      ? "下一步：女巫"
      : step === NIGHT_STEPS.WITCH
        ? "完成夜晚行動"
        : "夜晚已完成";

  const skipText = step === NIGHT_STEPS.WOLF
    ? "跳過本步：狼人不殺"
    : step === NIGHT_STEPS.SEER
      ? "跳過本步：預言家不查"
      : step === NIGHT_STEPS.WITCH
        ? "跳過本步：女巫不用藥"
        : "";

  return `
    <div class="night-step-actions">
      <button id="previousNightStepButton" type="button" ${canGoPrevious ? "" : "disabled"}>上一步</button>
      ${canGoNext && !stepDone ? `<button id="skipNightStepButton" type="button">${skipText}</button>` : ""}
      ${canGoNext ? `<button id="nextNightStepButton" type="button" class="primary" ${stepDone ? "" : "disabled"}>${nextText}</button>` : ""}
    </div>
    ${!stepDone && step !== NIGHT_STEPS.READY ? `<p class="hint">${escapeHtml(getNightStepPendingText(step))}</p>` : ""}
    ${stepDone && step !== NIGHT_STEPS.READY ? `<p class="hint">本步已完成，可由主持人手動進入下一步，不必等待倒數。</p>` : ""}
  `;
}


// 產生狼人行動控制區
function renderWolfActionControlsHtml(state, targets, currentTargetId) {
  if (targets.length === 0) {
    return `
      <div class="night-action-summary">
        <p>目前沒有可擊殺的存活好人目標。</p>
        <p class="hint">你仍可直接進入白天，系統會顯示平安夜。</p>
      </div>
    `;
  }

  const locked = isWolfActionLockedByWitch();
  const lockedAttr = locked ? "disabled" : "";
  const lockedClass = locked ? "locked" : "";
  const lockedNote = locked
    ? `<div class="locked-note">女巫行動已確認，狼人擊殺目標已鎖定，避免夜晚結算前後矛盾。</div>`
    : "";

  return `
    <div class="night-action-form">
      ${lockedNote}

      <div class="field">
        <label for="wolfKillTargetSelect">選擇今晚狼人擊殺目標</label>
        <select id="wolfKillTargetSelect" class="${lockedClass}" ${lockedAttr}>
          <option value="">請選擇目標</option>
          ${targets
            .map((player) => {
              const selected = player.id === currentTargetId ? "selected" : "";
              return `<option value="${player.id}" ${selected}>${escapeHtml(player.name)}</option>`;
            })
            .join("")}
        </select>
      </div>

      <div class="vote-actions">
        <button id="randomSelectWolfKillButton" type="button" ${lockedAttr}>隨機選 1 個目標</button>
        <button id="submitWolfKillButton" type="button" class="primary" ${lockedAttr}>確認狼人擊殺目標</button>
        <button id="clearWolfActionButton" type="button" ${lockedAttr}>清除狼人擊殺目標</button>
      </div>
    </div>
  `;
}

// 產生預言家行動控制區
function renderSeerActionControlsHtml(state, seer, targets, currentTargetId) {
  if (!seer) {
    return `
      <div class="night-action-summary">
        <p>場上沒有預言家。</p>
      </div>
    `;
  }

  if (!seer.alive) {
    return `
      <div class="night-action-summary">
        <p>預言家已死亡，不能查驗。</p>
      </div>
    `;
  }

  if (targets.length === 0) {
    return `
      <div class="night-action-summary">
        <p>目前沒有可查驗的存活目標。</p>
      </div>
    `;
  }

  const locked = Boolean(state.nightActions && state.nightActions.seerCheckLocked);
  const lockedAttr = locked ? "disabled" : "";
  const lockedClass = locked ? "locked" : "";
  const lockedNote = locked
    ? `
      <div class="locked-note">
        預言家本晚已完成查驗，目標已鎖定。正式流程不能重選；若只是開發測試，可用 DEV_MODE「清除預言家查驗」。
      </div>
    `
    : `
      <p class="hint">先選目標，不會得到結果；按「確認預言家查驗」後才會顯示結果並鎖定本晚查驗。</p>
    `;

  return `
    <div class="night-action-form">
      ${lockedNote}

      <div class="field">
        <label for="seerCheckTargetSelect">選擇今晚預言家查驗目標</label>
        <select id="seerCheckTargetSelect" class="${lockedClass}" ${lockedAttr}>
          <option value="">請選擇查驗目標</option>
          ${targets
            .map((player) => {
              const selected = player.id === currentTargetId ? "selected" : "";
              return `<option value="${player.id}" ${selected}>${escapeHtml(player.name)}</option>`;
            })
            .join("")}
        </select>
      </div>

      <div class="vote-actions">
        <button id="randomSelectSeerCheckButton" type="button" ${lockedAttr}>隨機選 1 個查驗目標</button>
        <button id="submitSeerCheckButton" type="button" class="primary" ${lockedAttr}>確認預言家查驗</button>
        <button id="clearSeerActionButton" type="button" ${lockedAttr}>清除查驗目標</button>
      </div>
    </div>
  `;
}

// 產生預言家查驗結果顯示
function renderSeerResultHtml(state) {
  if (!state.lastSeerResult) {
    return `
      <div class="night-action-summary">
        <p class="hint">尚無預言家查驗結果。選擇目標後，必須按「確認預言家查驗」才會得到結果。</p>
      </div>
    `;
  }

  return `
    <div class="seer-result-card">
      <p><strong>查驗結果：</strong>${escapeHtml(state.lastSeerResult.targetPlayerName)} 是 ${escapeHtml(state.lastSeerResult.resultText)}</p>
      <p class="hint">第 ${state.lastSeerResult.dayNumber} 天夜晚｜此結果不會出現在白天公告。</p>
    </div>
  `;
}

// v0.0.7 新增：產生女巫行動控制區
function renderWitchActionControlsHtml(state, witch, currentSaveTargetId, currentPoisonTargetId) {
  if (!witch) {
    return `
      <div class="night-action-summary">
        <p>場上沒有女巫。</p>
      </div>
    `;
  }

  if (!witch.alive) {
    return `
      <div class="night-action-summary">
        <p>女巫已死亡，不能行動。</p>
      </div>
    `;
  }

  const locked = Boolean(state.nightActions && state.nightActions.witchActionLocked);
  const lockedAttr = locked ? "disabled" : "";
  const lockedClass = locked ? "locked" : "";
  const wolfTarget = getWolfTargetPlayer();
  const poisonTargets = localClient.isHost ? getWitchPoisonTargets() : state.players.filter((player) => player.alive && player.id !== localClient.playerId);

  return `
    <div class="potion-status-list">
      <span class="potion-pill ${state.witchState.hasAntidote ? "available" : "used"}">
        解藥：${state.witchState.hasAntidote ? "尚未使用" : "已使用"}
      </span>
      <span class="potion-pill ${state.witchState.hasPoison ? "available" : "used"}">
        毒藥：${state.witchState.hasPoison ? "尚未使用" : "已使用"}
      </span>
    </div>

    ${locked ? `<div class="locked-note">女巫本晚已確認行動，不能更改。進入下一夜後會重新開放。</div>` : ""}

    <div class="night-action-form">
      <h4>解藥</h4>
      ${renderWitchAntidoteHtml(state, witch, wolfTarget, currentSaveTargetId, lockedAttr, lockedClass)}

      <h4>毒藥</h4>
      ${renderWitchPoisonHtml(state, poisonTargets, currentPoisonTargetId, lockedAttr, lockedClass)}

      <div class="vote-actions">
        <button id="submitWitchActionButton" type="button" class="primary" ${lockedAttr}>確認女巫行動</button>
        <button id="clearWitchActionButton" type="button" ${lockedAttr}>清除女巫行動</button>
      </div>
    </div>
  `;
}

// v0.0.7 新增：產生解藥介面
function renderWitchAntidoteHtml(state, witch, wolfTarget, currentSaveTargetId, lockedAttr, lockedClass) {
  if (!state.witchState.hasAntidote) {
    return `
      <div class="night-action-summary">
        <p>解藥已使用，不能再救人。</p>
      </div>
    `;
  }

  if (!wolfTarget) {
    return `
      <div class="night-action-summary">
        <p>狼人尚未確認擊殺目標，暫時不能使用解藥。</p>
        <p class="hint">請先在狼人行動中確認擊殺目標。</p>
      </div>
    `;
  }

  const isSelfSave = wolfTarget.id === witch.id;
  const selfSaveBlocked = isSelfSave && state.dayNumber !== 1;
  const disabled = selfSaveBlocked ? "disabled" : lockedAttr;
  const selectClass = selfSaveBlocked ? "locked" : lockedClass;

  return `
    <div class="night-action-summary">
      <p><strong>今晚被狼人擊殺的玩家：</strong>${escapeHtml(wolfTarget.name)}</p>
      <p class="hint">第 1 天夜晚女巫可以自救；第 2 天夜晚起不可自救。</p>
    </div>

    ${selfSaveBlocked ? `<div class="witch-warning">第 2 天夜晚起女巫不可自救。</div>` : ""}

    <div class="field">
      <label for="witchSaveSelect">是否使用解藥</label>
      <select id="witchSaveSelect" class="${selectClass}" ${disabled}>
        <option value="">不使用解藥</option>
        <option value="${wolfTarget.id}" ${currentSaveTargetId === wolfTarget.id ? "selected" : ""}>使用解藥救 ${escapeHtml(wolfTarget.name)}</option>
      </select>
    </div>
  `;
}

// v0.0.7 新增：產生毒藥介面
function renderWitchPoisonHtml(state, targets, currentPoisonTargetId, lockedAttr, lockedClass) {
  if (!state.witchState.hasPoison) {
    return `
      <div class="night-action-summary">
        <p>毒藥已使用，不能再毒人。</p>
      </div>
    `;
  }

  if (targets.length === 0) {
    return `
      <div class="night-action-summary">
        <p>目前沒有可毒殺的存活目標。</p>
      </div>
    `;
  }

  return `
    <div class="field">
      <label for="witchPoisonSelect">選擇毒藥目標</label>
      <select id="witchPoisonSelect" class="${lockedClass}" ${lockedAttr}>
        <option value="">不使用毒藥</option>
        ${targets
          .map((player) => {
            const selected = player.id === currentPoisonTargetId ? "selected" : "";
            return `<option value="${player.id}" ${selected}>${escapeHtml(player.name)}</option>`;
          })
          .join("")}
      </select>
    </div>
    <p class="hint">女巫不能毒自己。v0.0.8 起標準規則禁止同夜救又毒。</p>
  `;
}

// v0.0.7.1 新增：DEV_MODE 詳細夜晚結果
// 正式公開公告不顯示死因與救人資訊；這裡只給開發測試用。
function renderDevNightDetailHtml(result) {
  if (!DEV_MODE || !result) {
    return "";
  }

  const deaths = result.deaths || [];
  const deathDetails = deaths.length > 0
    ? `
      <ul class="morning-death-list">
        ${deaths
          .map((death) => {
            return `<li>${escapeHtml(death.playerName)}｜${formatDeathReason(death.reason)}</li>`;
          })
          .join("")}
      </ul>
    `
    : `<p>無死亡。</p>`;

  const savedDetail = result.savedPlayerName
    ? `<p>女巫解藥：救了 ${escapeHtml(result.savedPlayerName)}</p>`
    : `<p>女巫解藥：未生效或未使用</p>`;

  const poisonDetail = result.usedPoison
    ? `<p>女巫毒藥：已使用</p>`
    : `<p>女巫毒藥：未使用</p>`;

  return `
    <details class="dev-night-detail">
      <summary>DEV 詳細夜晚結果（測試用，正式公開公告不顯示）</summary>
      <div class="dev-night-detail-content">
        <p><strong>死亡細節：</strong></p>
        ${deathDetails}
        ${savedDetail}
        ${poisonDetail}
      </div>
    </details>
  `;
}

// 顯示白天公告 / 夜晚結果
function renderMorningAnnouncement(state) {
  if (!state.started) {
    morningAnnouncementBadge.textContent = "尚無結果";
    morningAnnouncementBadge.className = "badge muted";
    morningAnnouncementArea.className = "morning-announcement-area empty";
    morningAnnouncementArea.textContent = "尚無夜晚結果。";
    return;
  }

  const result = state.lastNightResult;

  if (!result) {
    morningAnnouncementBadge.textContent = "尚無結果";
    morningAnnouncementBadge.className = "badge muted";
    morningAnnouncementArea.className = "morning-announcement-area empty";
    morningAnnouncementArea.textContent = "尚無夜晚結果。";
    return;
  }

  const deaths = result.deaths || [];

  if (deaths.length > 0) {
    morningAnnouncementBadge.textContent = `${deaths.length} 人死亡`;
    morningAnnouncementBadge.className = "badge danger";
    morningAnnouncementArea.className = "morning-announcement-area";
    morningAnnouncementArea.innerHTML = `
      <div class="morning-card death">
        <p><strong>昨晚死亡：</strong></p>
        <ul class="morning-death-list">
          ${deaths
            .map((death) => {
              return `<li>${escapeHtml(death.playerName)}</li>`;
            })
            .join("")}
        </ul>
        <p class="public-announcement-note">公開公告不顯示死因，也不顯示女巫是否救人。</p>
        <p class="hint">第 ${result.dayNumber} 天夜晚</p>
        ${renderDevNightDetailHtml(result)}
      </div>
    `;
    return;
  }

  if (result.reason === "no_death" || result.savedPlayerName) {
    morningAnnouncementBadge.textContent = "平安夜";
    morningAnnouncementBadge.className = "badge success";
    morningAnnouncementArea.className = "morning-announcement-area";
    morningAnnouncementArea.innerHTML = `
      <div class="morning-card peace">
        <p><strong>昨晚平安夜，沒有人死亡。</strong></p>
        <p class="public-announcement-note">公開公告不顯示是否有人被解藥救回。</p>
        <p class="hint">第 ${result.dayNumber} 天夜晚</p>
        ${renderDevNightDetailHtml(result)}
      </div>
    `;
    return;
  }

  morningAnnouncementBadge.textContent = "無效結果";
  morningAnnouncementBadge.className = "badge muted";
  morningAnnouncementArea.className = "morning-announcement-area";
  morningAnnouncementArea.innerHTML = `
    <div class="morning-card">
      <p>昨晚沒有有效死亡結果。</p>
      ${renderDevNightDetailHtml(result)}
    </div>
  `;
}

// 顯示 DEV_MODE 開發者測試工具

function getDevStateViewLabel(playerId) {
  if (playerId === "__god__") {
    return "上帝視角";
  }

  const player = getPlayerById(playerId);

  if (!player) {
    return "未知玩家視角";
  }

  const roleText = player.role || "未分配";
  return `${player.id} ${player.name} - ${roleText}`;
}

function renderDevStateViewOptionsHtml() {
  const godSelected = devStateViewPlayerId === "__god__" ? "selected" : "";
  const playerOptions = gameState.players
    .map((player) => {
      const selected = player.id === devStateViewPlayerId ? "selected" : "";
      const roleText = player.role || "未分配";
      const aliveText = player.alive ? "存活" : "死亡";

      return `<option value="${escapeHtml(player.id)}" ${selected}>玩家視角：${escapeHtml(player.id)} ${escapeHtml(player.name)} - ${escapeHtml(roleText)}｜${aliveText}</option>`;
    })
    .join("");

  return `
    <option value="__god__" ${godSelected}>上帝視角（未清洗完整 gameState）</option>
    ${playerOptions}
  `;
}

function renderDevPanel(state = gameState) {
  if (!DEV_MODE) {
    devModeSection.style.display = "none";
    return;
  }

  devModeSection.style.display = "";

  const hasSelectedPlayer = gameState.players.some((player) => player.id === devStateViewPlayerId);

  if (devStateViewPlayerId !== "__god__" && !hasSelectedPlayer) {
    devStateViewPlayerId = "__god__";
  }

  const selectedState = devStateViewPlayerId === "__god__"
    ? gameState
    : getSanitizedState(devStateViewPlayerId);
  const safeState = JSON.stringify(selectedState, null, 2);
  const stateTitle = devStateViewPlayerId === "__god__"
    ? "目前 gameState（上帝視角）"
    : `目前 sanitizedState（${getDevStateViewLabel(devStateViewPlayerId)}）`;

  devPanelArea.innerHTML = `
    <div class="dev-warning">
      DEV_MODE 是開發者測試工具，不是正式玩家功能。這裡的按鈕會直接改變遊戲狀態。<br>
      「快測：隨機殺 1 人並進白天」每按一次只模擬一個夜晚；如果想只選目標不結算，請用夜晚行動面板的「隨機選 1 個目標」。<br>
      預言家查驗結果是私密資訊，只會顯示在夜晚行動面板與 gameState，不會進入白天公告。預言家確認查驗後會鎖定本晚目標，不能一直換目標刷結果。<br>
      女巫藥水是整局消耗品；v0.0.8 標準規則禁止女巫同夜救又毒。DEV_MODE 可重置藥水方便反覆測試。<br>
      v0.0.9.5 新增客戶端身分切換器：可模擬純主持人、玩家兼主持人、純玩家，直接檢查 UI 是否依 renderState 渲染。
    </div>

    <div class="dev-actions">
      <button type="button" data-dev-action="fill-6">建立 6 人測試局</button>
      <button type="button" data-dev-action="fill-8">建立 8 人測試局</button>
      <button type="button" data-dev-action="fill-10">建立 10 人測試局</button>
      <button type="button" data-dev-action="go-night">快速進入夜晚</button>
      <button type="button" data-dev-action="random-wolf-kill-day" class="primary">快測：隨機殺 1 人並進白天</button>
      <button type="button" data-dev-action="random-seer-check">快測：隨機預言家查驗</button>
      <button type="button" data-dev-action="clear-seer-check">清除預言家查驗</button>
      <button type="button" data-dev-action="random-witch-poison">快測：隨機女巫毒人</button>
      <button type="button" data-dev-action="clear-witch-action">清除女巫行動</button>
      <button type="button" data-dev-action="reset-witch-potions">重置女巫藥水</button>
      <button type="button" data-dev-action="go-vote">快速進入投票階段</button>
      <button type="button" data-dev-action="auto-vote-resolve" class="primary">隨機投票並結算</button>
      <button type="button" data-dev-action="good-win" class="success">測試好人勝利</button>
      <button type="button" data-dev-action="wolf-win" class="danger">測試狼人勝利</button>
      <button type="button" data-dev-action="clear-votes">清空本輪投票</button>
      <button type="button" data-dev-action="next-night">強制進入下一夜</button>
    </div>

    ${renderConsistencyReportHtml(lastConsistencyReport)}

    <div class="dev-state-box client-identity-box">
      <div class="dev-state-header">
        <div>
          <h3>客戶端身分切換器</h3>
          <p class="hint">目前身分：${escapeHtml(getLocalClientLabel())}。切換後會更新 localClient 並重新 renderAll()。</p>
        </div>
        <label class="dev-view-select-label" for="localClientSelect">
          localClient
          <select id="localClientSelect">
            ${renderLocalClientOptionsHtml()}
          </select>
        </label>
      </div>
      <pre class="dev-state-pre">${escapeHtml(JSON.stringify(localClient, null, 2))}</pre>
    </div>

    <div class="dev-state-box">
      <div class="dev-state-header">
        <div>
          <h3>${escapeHtml(stateTitle)}</h3>
          <p class="hint">上帝視角顯示完整 gameState；玩家視角顯示 getSanitizedState(playerId) 清洗後的 JSON。</p>
        </div>
        <label class="dev-view-select-label" for="devStateViewSelect">
          視角模擬器
          <select id="devStateViewSelect">
            ${renderDevStateViewOptionsHtml()}
          </select>
        </label>
      </div>
      <pre class="dev-state-pre">${escapeHtml(safeState)}</pre>
    </div>
  `;
}

// 取得勝負顯示文字
function getWinnerTitle(winner) {
  if (winner === "good") return "好人陣營勝利。";
  if (winner === "wolf") return "狼人陣營勝利。";
  if (winner === "draw") return "雙方全滅，本局平手。";
  return "尚未分出勝負。";
}

// 產生勝負提示卡片 HTML
function renderWinnerCardHtml(state = gameState) {
  if (!state.winner) {
    return "";
  }

  const drawClass = state.winner === "draw" ? " draw" : "";

  return `
    <div class="winner-card${drawClass}">
      ${escapeHtml(getWinnerTitle(state.winner))}
    </div>
  `;
}

// 根據角色回傳 CSS class
function getRoleClass(role) {
  if (role === "狼人") return "wolf";
  if (role === "預言家") return "seer";
  if (role === "女巫") return "witch";
  if (role === "平民") return "villager";
  return "";
}

// 將內部陣營名稱轉成中文顯示
function formatTeamName(team) {
  if (team === "wolf") return "狼人";
  if (team === "good") return "好人";
  if (team === "draw") return "平手";
  return "未知";
}

// 將死亡原因轉成中文顯示
function formatDeathReason(reason) {
  if (reason === "vote") return "投票放逐";
  if (reason === "manual") return "手動標記";
  if (reason === "dev_good_win") return "DEV 好人勝利測試";
  if (reason === "dev_wolf_win") return "DEV 狼人勝利測試";
  if (reason === "wolf_kill") return "狼人擊殺";
  if (reason === "witch_poison") return "女巫毒殺";
  if (reason === "invalid_witch_double_action") return "女巫同夜雙用違規";
  return "未知原因";
}

// 避免玩家名稱中的特殊字元影響 HTML
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}



// [Legacy / Deprecated] 舊版手機端投票下拉選單更新函式，v0.0.11 起已改由 Target Cards 與 mobileDraft 控制
function updateMobileVoteTargetOptions(voterId) {
  const targetSelect = document.querySelector("#mobileVoteTargetSelect");

  if (!targetSelect) {
    return;
  }

  const renderState = getRenderState();
  const targets = voterId
    ? getVoteTargetsFromState(renderState, voterId)
    : getAlivePlayersFromState(renderState);

  targetSelect.innerHTML = `
    <option value="">請選擇</option>
    ${targets
      .map((player) => `<option value="${player.id}">${escapeHtml(player.name)}</option>`)
      .join("")}
  `;
}

function bindMobileDirectActions() {
  const buttons = document.querySelectorAll("button[data-mobile-intent], button[data-mobile-action]");
  buttons.forEach((btn) => {
    if (btn._hasDirectBind) return;
    btn._hasDirectBind = true;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (btn.dataset.mobileIntent) {
        let payload = {};
        try { if (btn.dataset.payload) payload = JSON.parse(btn.dataset.payload); } catch (err) {}
        handleMobileIntent(btn.dataset.mobileIntent, payload);
      } else if (btn.dataset.mobileAction) {
        handleMobileAction(btn.dataset.mobileAction);
      }
    });
  });
}

function handleMobileIntent(intent, payload = {}) {
  if (!intent) return;

  if (intent === "ADD_PLAYER") {
    const input = document.querySelector("#mobilePlayerNameInput");
    if (input && input.value.trim()) {
      playerNameInput.value = input.value;
      addPlayer();
    }
  } else if (intent === "FILL_TEST_PLAYERS") {
    fillTestPlayersByCount(payload.count || 6);
  } else if (intent === "START_GAME") {
    startGame();
  } else if (intent === "NEXT_PHASE") {
    goToNextPhase();
  } else if (intent === "RESET_GAME") {
    resetGame();
  } else if (intent === "PREVIOUS_NIGHT_STEP") {
    goToPreviousNightStep();
  } else if (intent === "SKIP_NIGHT_STEP") {
    skipCurrentNightStep();
  } else if (intent === "NEXT_NIGHT_STEP") {
    const step = getNightStep();
    if (step === NIGHT_STEPS.READY) {
      goToNextPhase();
    } else {
      goToNextNightStep();
    }
  } else if (intent === "SELECT_WOLF_TARGET") {
    mobileDraft.wolfTargetId = payload.targetId || "";
    wolfKillDraftTargetId = mobileDraft.wolfTargetId;
    renderAll();
  } else if (intent === "SUBMIT_WOLF_TARGET") {
    submitWolfKill(mobileDraft.wolfTargetId || wolfKillDraftTargetId);
  } else if (intent === "SELECT_SEER_TARGET") {
    mobileDraft.seerTargetId = payload.targetId || "";
    seerCheckDraftTargetId = mobileDraft.seerTargetId;
    renderAll();
  } else if (intent === "SUBMIT_SEER_TARGET") {
    submitSeerCheck(mobileDraft.seerTargetId || seerCheckDraftTargetId);
  } else if (intent === "SELECT_WITCH_SAVE") {
    mobileDraft.witchSaveTargetId = payload.targetId || "";
    witchSaveDraftTargetId = mobileDraft.witchSaveTargetId;
    if (mobileDraft.witchSaveTargetId) {
      mobileDraft.witchPoisonTargetId = "";
      witchPoisonDraftTargetId = "";
    }
    renderAll();
  } else if (intent === "SELECT_WITCH_POISON") {
    mobileDraft.witchPoisonTargetId = payload.targetId || "";
    witchPoisonDraftTargetId = mobileDraft.witchPoisonTargetId;
    if (mobileDraft.witchPoisonTargetId) {
      mobileDraft.witchSaveTargetId = "";
      witchSaveDraftTargetId = "";
    }
    renderAll();
  } else if (intent === "SUBMIT_WITCH_ACTION") {
    submitWitchAction();
  } else if (intent === "SELECT_VOTE_VOTER") {
    mobileDraft.voteVoterId = payload.targetId || "";
    updateMobileVoteTargetOptions(mobileDraft.voteVoterId);
    renderAll();
  } else if (intent === "SELECT_VOTE_TARGET") {
    mobileDraft.voteTargetId = payload.targetId || "";
    renderAll();
  } else if (intent === "SUBMIT_VOTE") {
    const voterId = localClient.isHost ? (mobileDraft.voteVoterId || "") : localClient.playerId;
    const targetId = mobileDraft.voteTargetId || "";
    submitVote(voterId, targetId);
    if (voterId && targetId) {
      mobileDraft.voteVoterId = "";
      mobileDraft.voteTargetId = "";
      renderAll();
    }
  } else if (intent === "RESOLVE_VOTE") {
    resolveVote();
  } else if (intent === "AUTO_FILL_VOTES") {
    autoFillRemainingVotes();
  }
}

// [Legacy / Deprecated] 舊版手機端事件處理器，v0.0.11 起主要操作已遷移至 handleMobileIntent
function handleMobileAction(action) {
  if (!action) {
    return;
  }

  if (action === "add-player") {
    const input = document.querySelector("#mobilePlayerNameInput");
    if (input) {
      playerNameInput.value = input.value;
    }
    addPlayer();
  }

  if (action === "fill-6") {
    fillTestPlayersByCount(6);
  }

  if (action === "start") {
    startGame();
  }

  if (action === "next-phase") {
    goToNextPhase();
  }

  if (action === "reset") {
    resetGame();
  }

  if (action === "previous-night-step") {
    goToPreviousNightStep();
  }

  if (action === "skip-night-step") {
    skipCurrentNightStep();
  }

  if (action === "next-night-step") {
    const step = getNightStep();

    if (step === NIGHT_STEPS.READY) {
      goToNextPhase();
      return;
    }

    goToNextNightStep();
  }

  if (action === "submit-wolf") {
    const select = document.querySelector("#mobileWolfTargetSelect");
    submitWolfKill(select ? select.value : "");
  }

  if (action === "submit-seer") {
    const select = document.querySelector("#mobileSeerTargetSelect");
    submitSeerCheck(select ? select.value : "");
  }

  if (action === "submit-witch") {
    const saveSelect = document.querySelector("#mobileWitchSaveSelect");
    const poisonSelect = document.querySelector("#mobileWitchPoisonSelect");

    witchSaveDraftTargetId = saveSelect ? saveSelect.value : "";
    witchPoisonDraftTargetId = poisonSelect ? poisonSelect.value : "";
    submitWitchAction();
  }

  if (action === "submit-vote") {
    const voterSelect = document.querySelector("#mobileVoterSelect");
    const targetSelect = document.querySelector("#mobileVoteTargetSelect");
    const voterId = localClient.isHost
      ? (voterSelect ? voterSelect.value : "")
      : localClient.playerId;
    const targetId = targetSelect ? targetSelect.value : "";

    submitVote(voterId, targetId);
  }

  if (action === "resolve-vote") {
    resolveVote();
  }
}

// 事件綁定
addPlayerButton.addEventListener("click", addPlayer);
startGameButton.addEventListener("click", startGame);
nextPhaseButton.addEventListener("click", goToNextPhase);
resetGameButton.addEventListener("click", resetGame);
fillTestPlayersButton.addEventListener("click", fillTestPlayers);

playerNameInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    addPlayer();
  }
});

playerList.addEventListener("click", (event) => {
  const removeId = event.target.dataset.removeId;

  if (removeId) {
    removePlayer(removeId);
  }
});

hostPanelArea.addEventListener("click", (event) => {
  const markDeadId = event.target.dataset.markDeadId;
  const reviveId = event.target.dataset.reviveId;

  if (markDeadId) {
    handleManualDeath(markDeadId);
  }

  if (reviveId) {
    revivePlayer(reviveId);
  }
});

votePanelArea.addEventListener("change", (event) => {
  if (event.target.id === "voterSelect") {
    updateVoteTargetOptions(event.target.value);
  }
});

votePanelArea.addEventListener("click", (event) => {
  if (event.target.id === "submitVoteButton") {
    const voterSelect = document.querySelector("#voterSelect");
    const targetSelect = document.querySelector("#targetSelect");

    submitVote(voterSelect ? voterSelect.value : "", targetSelect ? targetSelect.value : "");
  }

  if (event.target.id === "resolveVoteButton") {
    resolveVote();
  }

  if (event.target.id === "autoFillVotesButton") {
    autoFillRemainingVotes();
  }
});

if (nightActionArea) {
  nightActionArea.addEventListener("change", (event) => {
    if (event.target.id === "wolfKillTargetSelect") {
      wolfKillDraftTargetId = event.target.value;
    }

    if (event.target.id === "seerCheckTargetSelect") {
      seerCheckDraftTargetId = event.target.value;
    }

    if (event.target.id === "witchSaveSelect") {
      witchSaveDraftTargetId = event.target.value;
      if (witchSaveDraftTargetId) {
        witchPoisonDraftTargetId = "";
        const poisonSelect = document.querySelector("#witchPoisonSelect");
        if (poisonSelect) poisonSelect.value = "";
      }
    }

    if (event.target.id === "witchPoisonSelect") {
      witchPoisonDraftTargetId = event.target.value;
      if (witchPoisonDraftTargetId) {
        witchSaveDraftTargetId = "";
        const saveSelect = document.querySelector("#witchSaveSelect");
        if (saveSelect) saveSelect.value = "";
      }
    }
  });

  nightActionArea.addEventListener("click", (event) => {
    if (event.target.id === "randomSelectWolfKillButton") {
      randomSelectWolfKillTarget();
    }

    if (event.target.id === "submitWolfKillButton") {
      const targetSelect = document.querySelector("#wolfKillTargetSelect");
      submitWolfKill(targetSelect ? targetSelect.value : wolfKillDraftTargetId);
    }

    if (event.target.id === "clearWolfActionButton") {
      if (isWolfActionLockedByWitch()) {
        setMessage("女巫行動已鎖定，不能再清除狼人擊殺目標。", "error");
        renderMessage();
        return;
      }

      gameState.nightActions.wolfTargetId = null;
      gameState.nightActions.wolfSkipped = false;
      wolfKillDraftTargetId = "";
      setMessage("狼人擊殺目標已清除。");
      renderAll();
    }

    if (event.target.id === "randomSelectSeerCheckButton") {
      randomSelectSeerCheckTarget();
    }

    if (event.target.id === "submitSeerCheckButton") {
      const targetSelect = document.querySelector("#seerCheckTargetSelect");
      submitSeerCheck(targetSelect ? targetSelect.value : seerCheckDraftTargetId);
    }

    if (event.target.id === "clearSeerActionButton") {
      clearSeerAction();
    }

    if (event.target.id === "submitWitchActionButton") {
      const saveSelect = document.querySelector("#witchSaveSelect");
      const poisonSelect = document.querySelector("#witchPoisonSelect");

      witchSaveDraftTargetId = saveSelect ? saveSelect.value : witchSaveDraftTargetId;
      witchPoisonDraftTargetId = poisonSelect ? poisonSelect.value : witchPoisonDraftTargetId;
      submitWitchAction();
    }

    if (event.target.id === "clearWitchActionButton") {
      clearWitchAction();
    }

    if (event.target.id === "nextNightStepButton") {
      goToNextNightStep();
    }

    if (event.target.id === "previousNightStepButton") {
      goToPreviousNightStep();
    }

    if (event.target.id === "skipNightStepButton") {
      skipCurrentNightStep();
    }
  });
}


function setupActionContainerListeners(container) {
  if (!container) return;

  container.addEventListener("click", (event) => {
    const intentButton = event.target.closest("[data-mobile-intent]");
    if (intentButton) {
      if (intentButton._hasDirectBind) return;
      const intent = intentButton.dataset.mobileIntent;
      let payload = {};
      try { if (intentButton.dataset.payload) payload = JSON.parse(intentButton.dataset.payload); } catch (err) {}
      handleMobileIntent(intent, payload);
      return;
    }

    const actionButton = event.target.closest("[data-mobile-action]");
    if (actionButton) {
      if (actionButton._hasDirectBind) return;
      handleMobileAction(actionButton.dataset.mobileAction);
    }
  });

  container.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.id === "mobilePlayerNameInput") {
      handleMobileIntent("ADD_PLAYER");
    }
  });

  container.addEventListener("change", (event) => {
    if (event.target.id === "mobileWolfTargetSelect") {
      wolfKillDraftTargetId = event.target.value;
      mobileDraft.wolfTargetId = event.target.value;
    }

    if (event.target.id === "mobileSeerTargetSelect") {
      seerCheckDraftTargetId = event.target.value;
      mobileDraft.seerTargetId = event.target.value;
    }

    if (event.target.id === "mobileWitchSaveSelect") {
      witchSaveDraftTargetId = event.target.value;
      mobileDraft.witchSaveTargetId = event.target.value;
      if (mobileDraft.witchSaveTargetId) {
        witchPoisonDraftTargetId = "";
        mobileDraft.witchPoisonTargetId = "";
        const poisonSelect = document.querySelector("#mobileWitchPoisonSelect");
        if (poisonSelect) poisonSelect.value = "";
      }
    }

    if (event.target.id === "mobileWitchPoisonSelect") {
      witchPoisonDraftTargetId = event.target.value;
      mobileDraft.witchPoisonTargetId = event.target.value;
      if (mobileDraft.witchPoisonTargetId) {
        witchSaveDraftTargetId = "";
        mobileDraft.witchSaveTargetId = "";
        const saveSelect = document.querySelector("#mobileWitchSaveSelect");
        if (saveSelect) saveSelect.value = "";
      }
    }

    if (event.target.id === "mobileVoterSelect") {
      updateMobileVoteTargetOptions(event.target.value);
    }
  });
}

setupActionContainerListeners(mobileGameArea);
setupActionContainerListeners(document.querySelector("#simpleHostControls"));

if (devPanelArea) {
  devPanelArea.addEventListener("change", (event) => {
    if (event.target.id === "devStateViewSelect") {
      devStateViewPlayerId = event.target.value || "__god__";
      renderDevPanel(getRenderState());
    }

    if (event.target.id === "localClientSelect") {
      applyLocalClientFromSelectValue(event.target.value);
    }
  });

  devPanelArea.addEventListener("click", (event) => {
    const action = event.target.dataset.devAction;

    if (!action) {
      return;
    }

    if (action === "fill-6") {
      fillTestPlayersByCount(6);
    }

    if (action === "fill-8") {
      fillTestPlayersByCount(8);
    }

    if (action === "fill-10") {
      fillTestPlayersByCount(10);
    }

    if (action === "go-night") {
      devGoToNightPhase();
    }

    if (action === "random-wolf-kill-day") {
      devRandomWolfKillAndGoDay();
    }

    if (action === "random-seer-check") {
      devRandomSeerCheck();
    }

    if (action === "clear-seer-check") {
      devClearSeerCheck();
    }

    if (action === "random-witch-poison") {
      devRandomWitchPoison();
    }

    if (action === "clear-witch-action") {
      devClearWitchAction();
    }

    if (action === "reset-witch-potions") {
      devResetWitchPotions();
    }

    if (action === "go-vote") {
      devGoToVotePhase();
    }

    if (action === "auto-vote-resolve") {
      devAutoVoteAndResolve();
    }

    if (action === "good-win") {
      devForceGoodWin();
    }

    if (action === "wolf-win") {
      devForceWolfWin();
    }

    if (action === "clear-votes") {
      devClearVotes();
    }

    if (action === "next-night") {
      devForceNextNight();
    }
  });
}

// 初始化畫面
renderAll();
