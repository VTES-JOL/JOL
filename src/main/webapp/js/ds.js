"use strict";

// ---------------------------------------------------------------------------
// REST API client — replaces DWR-generated DS.js
// ---------------------------------------------------------------------------
const _ctx = '/jol/api';

function _enc(s) { return encodeURIComponent(s); }

// Access tokens are short-lived; on a 401 we silently exchange the refresh cookie
// for a new one via /auth/refresh and retry the original call exactly once.
let _refreshing = null;
function _refresh() {
    if (!_refreshing) {
        _refreshing = fetch(_ctx + '/auth/refresh', { method: 'POST' })
            .finally(() => { _refreshing = null; });
    }
    return _refreshing;
}

function apiCall(method, path, body, opts) {
    const init = { method, headers: {'Content-Type': 'application/json'} };
    if (body !== null && body !== undefined) init.body = JSON.stringify(body);
    return fetch(_ctx + path, init)
        .then(r => {
            if (r.status === 401 && !opts?._retried) {
                return _refresh().then(rr => rr.ok
                    ? apiCall(method, path, body, Object.assign({}, opts, {_retried: true}))
                    : Promise.reject(new Error('401: Unauthorized')));
            }
            if (!r.ok) return r.text().then(msg => { throw new Error(`${r.status}: ${msg || r.statusText}`); });
            if (r.status === 204) return {};
            return r.json();
        })
        .then(data => { if (data !== undefined && opts?.callback) opts.callback(data); })
        .catch(err => opts?.errorHandler && opts.errorHandler(String(err)));
}

function apiGet(path, opts) { return apiCall('GET', path, null, opts); }
function apiPost(path, body, opts) { return apiCall('POST', path, body, opts); }
function apiPut(path, body, opts) { return apiCall('PUT', path, body, opts); }
function apiDel(path, opts) { return apiCall('DELETE', path, null, opts); }

function apiGetText(path, opts) {
    return fetch(_ctx + path)
        .then(r => { if (!r.ok) throw new Error(r.statusText); return r.text(); })
        .then(data => opts?.callback && opts.callback(data))
        .catch(err => opts?.errorHandler && opts.errorHandler(String(err)));
}

const DS = {
    // Navigation / polling
    init:                    (target, opts) => apiPost('/navigate', {target, init: true}, opts),
    navigate:                (target, opts) => apiPost('/navigate', {target}, opts),
    doPoll:                  (opts) => apiGet('/poll', opts),

    // Global chat
    chat:                    (text, opts) => apiPost('/chat', {text}, opts),

    // Lobby
    createGame:              (name, publicFlag, format, opts) => apiPost('/lobby/games', {name, publicFlag, format}, opts),
    startGame:               (game, opts) => apiPost(`/lobby/games/${_enc(game)}/start`, {}, opts),
    invitePlayer:            (game, player, opts) => apiPost(`/lobby/games/${_enc(game)}/invite`, {player}, opts),
    unInvitePlayer:          (game, player, opts) => apiDel(`/lobby/games/${_enc(game)}/invite/${_enc(player)}`, opts),
    registerDeck:            (gameName, deckName, opts) => apiPost(`/lobby/games/${_enc(gameName)}/deck`, {deckName}, opts),

    // Game actions
    submitForm:              (game, phase, command, chat, ping, opts) => apiPost(`/game/${_enc(game)}/submit`, {phase, command, chat, ping}, opts),
    endPlayerTurn:           (game, opts) => apiPost(`/game/${_enc(game)}/end-turn`, {}, opts),
    endTurn:                 (game, opts) => apiPost(`/game/${_enc(game)}/force-end-turn`, {}, opts),
    endGame:                 (name, opts) => apiDel(`/game/${_enc(name)}`, opts),
    gameChat:                (game, chat, opts) => apiPost(`/game/${_enc(game)}/chat`, {chat}, opts),
    doToggle:                (game, id, opts) => apiPost(`/game/${_enc(game)}/toggle/${_enc(id)}`, {}, opts),
    updateGlobalNotes:       (game, notes, opts) => apiPut(`/game/${_enc(game)}/notes/global`, {notes}, opts),
    updatePrivateNotes:      (game, notes, opts) => apiPut(`/game/${_enc(game)}/notes/private`, {notes}, opts),
    getState:                (game, forceLoad, opts) => apiPost(`/game/${_enc(game)}/state`, {forceLoad}, opts),
    rollbackGame:            (game, turn, opts) => apiPost(`/game/${_enc(game)}/rollback`, {turn}, opts),
    replacePlayer:           (game, existingPlayer, newPlayer, opts) => apiPut(`/game/${_enc(game)}/replace-player`, {existingPlayer, newPlayer}, opts),
    getGameDeck:             (game, opts) => apiGet(`/game/${_enc(game)}/deck`, opts),
    getGamePlayers:          (game, opts) => apiGet(`/game/${_enc(game)}/players`, opts),
    getGameTurns:            (game, opts) => apiGet(`/game/${_enc(game)}/turns`, opts),
    getHistory:              (game, turn, opts) => apiGet(`/game/${_enc(game)}/history?turn=${_enc(turn || '')}`, opts),

    // Decks
    filterDecks:             (filter, opts) => apiGet(`/decks?filter=${_enc(filter || '')}`, opts),
    saveDeck:                (deckName, contents, comment, opts) => apiPost('/decks', {deckName, contents, comment}, opts),
    deleteDeck:              (deckName, opts) => apiDel(`/decks/${_enc(deckName)}`, opts),
    loadDeck:                (deckName, opts) => apiPost('/decks/load', {deckName}, opts),
    newDeck:                 (opts) => apiPost('/decks/new', {}, opts),
    validate:                (contents, format, opts) => apiPost('/decks/validate', {contents, format}, opts),
    parseDeck:               (deckName, contents, opts) => apiPost('/decks/validate', {contents, format: ''}, opts),

    // User profile
    updateProfile:           (email, discordID, veknID, country, opts) => apiPut('/user/profile', {email, discordID, veknID, country}, opts),
    changePassword:          (newPassword, opts) => apiPut('/user/password', {newPassword}, opts),
    setUserPreferences:      (imageTooltips, notificationsEnabled, opts) => apiPut('/user/preferences', {imageTooltips, notificationsEnabled}, opts),
    setEdgeColor:            (color, opts) => apiPut('/user/edge-color', {color}, opts),
    addSubscription:         (subscription, opts) => apiPost('/subscription', subscription, opts),
    removeSubscription:      (endpoint, opts) => apiCall('DELETE', '/subscription', {endpoint}, opts),

    // Admin
    setRole:                 (player, role, value, opts) => apiPut(`/admin/player/${_enc(player)}/role`, {role, value}, opts),
    deletePlayer:            (playerName, opts) => apiDel(`/admin/player/${_enc(playerName)}`, opts),
    setMessage:              (message, opts) => apiPost('/admin/message', {message}, opts),
    getVekn:                 (playerName, opts) => apiGet(`/admin/player/${_enc(playerName)}/vekn`, opts),
    exportPastGamesAsCsv:    (opts) => apiGetText('/admin/export/games.csv', opts),
    statsPerPlayer:          (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/players`, {treshold, fromDate, toDate, isTourney}, opts),
    statsPerDeck:            (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/decks`, {treshold, fromDate, toDate, isTourney}, opts),
    statsPerNation:          (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/nations`, {treshold, fromDate, toDate, isTourney}, opts),
    statsPerOpponent:        (playerName, treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/performance/${_enc(playerName)}/players`, {treshold, fromDate, toDate, isTourney}, opts),
    statsPerGame:            (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/games`, {treshold, fromDate, toDate, isTourney}, opts),
    statsJolMonth:           (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/jol/month`, {treshold, fromDate, toDate, isTourney}, opts),
    statsJolHour:            (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/jol/hour`, {treshold, fromDate, toDate, isTourney}, opts),
    statsJolClans:           (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/jol/clans`, {treshold, fromDate, toDate, isTourney}, opts),
    statsPerformanceDeck:    (playerName, treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/performance/${_enc(playerName)}/decks`, {treshold, fromDate, toDate, isTourney}, opts),
    statsReactionPlayer:     (playerName, treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/reaction/${_enc(playerName)}`, {treshold, fromDate, toDate, isTourney}, opts),
    statsReactionAvg:        (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/reaction/avg`, {treshold, fromDate, toDate, isTourney}, opts),
    statsMetricsPlayer:      (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/metrics/player`, {treshold, fromDate, toDate, isTourney}, opts),
    statsMetricsGame:        (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/metrics/game`, {treshold, fromDate, toDate, isTourney}, opts),
    statsCommandsPlayer:     (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/commands/player`, {treshold, fromDate, toDate, isTourney}, opts),
    statsCommandsGame:       (treshold, fromDate, toDate, isTourney, opts) => apiPost(`/stats/commands/game`, {treshold, fromDate, toDate, isTourney}, opts),
    statsJolKpis:            (playerName, opts) => apiGet(`/stats/jol/kpis/${_enc(playerName)}`,  opts),
    updateSiteNotes:         (notes, opts) => apiPut('/admin/site-notes', {notes}, opts),
    clearSiteNotes:          (opts) => apiDel('/admin/site-notes', opts),

    // Tournament
    createTournament:        (tourName, regStart, regEnd, playStart, playEnd, tourFormat, gameFormat, rules, specRulesCon, specRules, numberOfRounds, reqId, originalName, opts) =>
                                 apiPost('/tournament', {tourName, regStart, regEnd, playStart, playEnd, tourFormat, gameFormat, rules, specRulesCon, specRules, numberOfRounds, reqId, originalName}, opts),
    loadTournamentDetails:   (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/details`, opts),
    getRoundsForTournament:  (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/rounds`, opts),
    getRoundsForTournamentCsv: (tourName, opts) => apiGetText(`/tournament/${_enc(tourName)}/rounds/csv`, opts),
    getTournamentPlayers:    (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/players`, opts),
    createTournamentTables:  (tourName, opts) => apiPost(`/tournament/${_enc(tourName)}/tables`, {}, opts),
    saveTables:              (tourName, rounds, opts) => apiPut(`/tournament/${_enc(tourName)}/rounds`, rounds, opts),
    importTables:            (tourName, csvData, opts) => apiPost(`/tournament/${_enc(tourName)}/rounds/import`, {csvData}, opts),
    createFinalTable:        (tourName, opts) => apiPost(`/tournament/${_enc(tourName)}/final`, {}, opts),
    loadFinalSeeding:        (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/seeding`, opts),
    endPlay:                 (tourName, opts) => apiPost(`/tournament/${_enc(tourName)}/end-play`, {}, opts),
    startFinals:             (tourName, opts) => apiPost(`/tournament/${_enc(tourName)}/start-finals`, {}, opts),
    getOpenTables:           (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/open-tables`, opts),
    getFinals:               (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/finals`, opts),
    getFinalSeating:         (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/final-seating`, opts),
    saveFinalSeating:        (tourName, seating, opts) => apiPut(`/tournament/${_enc(tourName)}/final-seating`, seating, opts),
    getFinalSummary:         (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/final-summary`, opts),
    closeFinal:              (tourName, opts) => apiPost(`/tournament/${_enc(tourName)}/final/close`, {}, opts),
    cleanupTournament:       (tourName, opts) => apiPost(`/tournament/${_enc(tourName)}/cleanup`, {}, opts),
    joinTournament:          (game, opts) => apiPost(`/tournament/${_enc(game)}/join`, {}, opts),
    leaveTournament:         (game, opts) => apiPost(`/tournament/${_enc(game)}/leave`, {}, opts),
    registerTournamentDeck:  (tournament, deckName, opts) => apiPost(`/tournament/${_enc(tournament)}/deck`, {deckName}, opts),
    resetTables:             (tourName, opts) => apiDel(`/tournament/${_enc(tourName)}/rounds`, opts),
    getFinalPlayers:         (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/final-players`, opts),
    saveFinal:               (tourName, players, opts) => apiPut(`/tournament/${_enc(tourName)}/final-players`, players, opts),
    getRegDelta:             (tourName, round, opts) => apiGet(`/tournament/${_enc(tourName)}/round-delta?round=${round}`, opts),
    getFinalDelta:           (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/final-delta`, opts),
    loadCrypt:               (tourName, player, opts) => apiGet(`/tournament/${_enc(tourName)}/crypt?player=${_enc(player)}`, opts),
    cryptCount:              (tourName, player, opts) => apiGet(`/tournament/${_enc(tourName)}/crypt-count?player=${_enc(player)}`, opts),
    tournamentAlreadyActive: (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/status`, opts),
    gameAlreadyStarted:      (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/game-started`, opts),
    getTournamentRounds:     (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/rounds-count`, opts),
    publishTournament:       (tourName, opts) => apiPost(`/tournament/${_enc(tourName)}/publish`, {}, opts),
    getRoundSummary:         (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/round-summary`, opts),
    closeTableGame:          (tourName, round, table, opts) => apiPost(`/tournament/${_enc(tourName)}/round/${round}/table/${table}/close`, {}, opts),
    timeoutTable:            (tourName, round, table, opts) => apiPost(`/tournament/${_enc(tourName)}/round/${round}/table/${table}/timeout`, {}, opts),
    recreateTable:           (tourName, round, table, csvData, opts) => apiPost(`/tournament/${_enc(tourName)}/round/${round}/table/${table}/recreate`, {csvData}, opts),
    getStandings:            (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/standings`, opts),
    getAllRegisteredPlayers:  (tourName, opts) => apiGet(`/tournament/${_enc(tourName)}/registered`, opts),
};
// ---------------------------------------------------------------------------

let version = null;
let refresher = null;
let game = null;
let ws = null;
let wsConnected = false;
let wsHeartbeat = null;
let wsReconnect = null;
let wsPongTimeout = null;
let player = null;
let currentPage = 'main';
let USER_TIMEZONE = moment.tz.guess();
let gameChatLastDay = null;
let globalChatLastPlayer = null;
let globalChatLastDay = null;
let globalChatLastTimestamp = null;
let TITLE = 'V:TES Online';
let DESKTOP_VIEWPORT_CONTENT = 'width=1024';
let profile = {
    email: "",
    discordID: "",
    updating: false,
    imageTooltipPreference: true,
    edgeColor: "#FFFFFF"
};
let swRegistration = null;

let pointerCanHover = window.matchMedia("(hover: hover)").matches;
let scrollChat = false;
let lastReceivedGlobalNotes = null;
let lastReceivedPrivateNotes = null;
let lastReceivedSiteNotes = null;
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

function errorhandler(errorString) {
    if (errorString && errorString.startsWith('401')) {
        location.href = '/jol/login';
        return;
    }
    $("#connectionMessage").removeClass("d-none");
    refresher = setTimeout(function() {
        DS.navigate(null, {callback: processData, errorHandler: errorhandler});
    }, 5000);
}

$(document).ready(function () {
    moment.tz.load({
        zones: [],
        links: [],
        version: '2024b'
    });
    const parts = window.location.pathname.replace(/^\/jol\//, '').split('/');
    let initialTarget = parts[0] || 'main';
    if (initialTarget === 'game' && parts[1]) initialTarget = 'g' + decodeURIComponent(parts[1]);
    DS.init(initialTarget, {callback: init, errorHandler: errorhandler});
    window.addEventListener('popstate', function(e) {
        const t = e.state && e.state.target ? e.state.target : 'main';
        navigateOrInit(t);
    });
    // A backgrounded/suspended tab can lose its WebSocket silently (no onclose
    // fires until the OS actually tears down the socket), so wsConnected can be
    // stale. When the tab becomes visible again, reconnect if needed and always
    // do one catch-up round trip so we don't miss anything sent while away.
    document.addEventListener('visibilitychange', function() {
        if (document.visibilityState !== 'visible') return;
        if (!ws || ws.readyState !== WebSocket.OPEN) {
            initWebSocket();
        }
        resync();
    });
});

function init(data) {
    if (localStorage.getItem("jol-theme") === "dark") {
        $("#wrapper").attr("data-bs-theme", "dark");
    }
    processData(data);
    $("h4.collapse").click(function () {
        $(this).next().slideToggle();
    });
    initWebSocket();
}

function initWebSocket() {
    if (wsReconnect) {
        clearTimeout(wsReconnect);
        wsReconnect = null;
    }
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        return;
    }

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/jol/ws/updates`;
    console.log('[WS] Connecting to', url);
    ws = new WebSocket(url);

    ws.onopen = () => {
        const wasConnected = wsConnected;
        wsConnected = true;
        $("#wsStatus").addClass("d-none");
        if (refresher) clearTimeout(refresher);
        console.log('[WS] Connected — push notifications active, polling suspended');
        // Re-join the game room if we're already on a game page (e.g. after reconnect)
        if (currentPage === 'game' && game) wsJoinGame(game);
        // Catch up on anything that happened while disconnected (e.g. tab was
        // backgrounded and the socket died silently, without an onclose event).
        if (!wasConnected) resync();
        if (wsHeartbeat) clearInterval(wsHeartbeat);
        wsHeartbeat = setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({type: 'ping'}));
                if (wsPongTimeout) clearTimeout(wsPongTimeout);
                wsPongTimeout = setTimeout(() => {
                    console.warn('[WS] Pong timeout — connection appears dead, forcing reconnect');
                    if (ws) ws.close();
                }, 10000);
            }
        }, 30000);
    };

    ws.onmessage = (evt) => {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'pong') {
            if (wsPongTimeout) {
                clearTimeout(wsPongTimeout);
                wsPongTimeout = null;
            }
            if (msg.version) checkVersion(msg.version);
            return;
        }
        console.log('[WS] Notification received:', msg, '(currentPage=' + currentPage + ', game=' + game + ')');
        if (refresher) clearTimeout(refresher);
        if (msg.type === 'game') {
            if (currentPage === 'game' && game === msg.id) {
                console.log('[WS] Triggering game refresh');
                refreshState(false);
            } else if (currentPage === 'main') {
                console.log('[WS] Game changed, refreshing main page');
                DS.doPoll({callback: processData, errorHandler: errorhandler});
            }
        } else if (msg.type === 'main' && currentPage === 'main') {
            console.log('[WS] Main state changed, refreshing');
            DS.doPoll({callback: processData, errorHandler: errorhandler});
        }
    };

    ws.onclose = (evt) => {
        wsConnected = false;
        if (wsHeartbeat) {
            clearInterval(wsHeartbeat);
            wsHeartbeat = null;
        }
        if (wsPongTimeout) {
            clearTimeout(wsPongTimeout);
            wsPongTimeout = null;
        }
        if (evt.code === 1008 || evt.reason === 'Unauthorized') {
            location.href = '/jol/login';
            return;
        }
        $("#wsStatus").removeClass("d-none");
        console.log('[WS] Connection closed (code=' + evt.code + '), falling back to polling, reconnecting in 5s');
        resync();
        wsReconnect = setTimeout(initWebSocket, 5000);
    };

    ws.onerror = (evt) => {
        console.error('[WS] Connection error', evt);
        ws.close();
    };
}

// Single catch-up round trip for whatever page is currently showing.
function resync() {
    if (currentPage === 'main') {
        DS.doPoll({callback: processData, errorHandler: errorhandler});
    } else if (currentPage === 'game' && game) {
        refreshState(false);
    }
}

function setPreferences(value) {
    profile.imageTooltipPreference = value;
}

function setEdgeColorPref(value) {
    profile.edgeColor = value;
}

const processDataHandlers = {
    checkVersion, navigate, loadGame,
    callbackMain, callbackLobby, callbackShowDecks, callbackAdmin,
    callbackProfile, callbackTournament, callbackTournamentAdmin,
    callbackAllGames, showStatus, setPreferences, setEdgeColorPref,
};

function processData(a) {
    $("#connectionMessage").addClass("d-none");
    for (const key in a) {
        const fn = processDataHandlers[key];
        if (fn) {
            fn(a[key]);
        } else {
            console.warn('[processData] unhandled key:', key);
        }
    }
}

function checkVersion(newVersion) {
    if (version === null) {
        version = newVersion;
    } else if (version !== newVersion) {
        alert("JOL version has changed. The application will reload.");
        location.reload();
    }
}

function callbackAllGames(data) {
    renderActiveGames(data.games);
    renderPastGames(data.history);
}

$(document).on('shown.bs.tab', '[data-bs-target="#pastGamesPane"]', function () {
    $('#exportCsvBtn').removeClass('d-none');
});
$(document).on('hidden.bs.tab', '[data-bs-target="#pastGamesPane"]', function () {
    $('#exportCsvBtn').addClass('d-none');
});

function createButton(config, fn, ...args) {
    let button = $("<button/>");
    if (config.text) {
        button.text(config.text);
    } else if (config.html) {
        button.html(config.html);
    }
    button.addClass(config.class);
    button.on('click', function () {
        if (!config.confirm || confirm(config.confirm)) {
            fn(...args, {callback: processData, errorHandler: errorhandler});
        }
    });
    return button;
}

function callbackAdmin(data) {
    let userRoles = $("#userRoles")
    userRoles.empty();
    $.each(data.userRoles, function (index, value) {
        let playerRow = $("<tr/>");
        let nameCell = $("<td/>").text(value.name);
        let onlineCell = $("<td/>").text(moment(value.lastOnline).tz("UTC").format("D-MMM-YY HH:mm z"));
        function roleCell(role) {
            let btn = value.roles.includes(role)
                ? createButton({html: '<i class="bi bi-x"></i>', class: "btn btn-outline-secondary btn-sm", confirm: "Are you sure you want to remove this role?"}, DS.setRole, value.name, role, false)
                : createButton({html: '<i class="bi bi-plus"></i>', class: "btn btn-outline-secondary btn-sm role-add-btn"}, DS.setRole, value.name, role, true);
            return $("<td/>").addClass("text-center").append(btn);
        }
        let judgeCell = roleCell("JUDGE");
        let superCell = roleCell("SUPER_USER");
        let playtestCell = roleCell("PLAYTESTER");
        let adminCell = roleCell("ADMIN");
        let tournamentCell = roleCell("TOURNAMENT_ADMIN");
        playerRow.append(nameCell, onlineCell, judgeCell, superCell, playtestCell, adminCell, tournamentCell);
        userRoles.append(playerRow);
    })
    let adminReplacementList = $("#adminReplacementList");
    let adminPlayerList = $("#adminPlayerList");
    adminReplacementList.empty();
    adminPlayerList.empty();
    $.each(data.substitutes, function (index, value) {
        let replacementOption = $("<option/>", {value: value, text: value});
        adminReplacementList.append(replacementOption);
        let playerOption = $("<option/>", {value: value, text: value});
        adminPlayerList.append(playerOption);
    })
    let deletePlayerList = $("#deletePlayerList");
    deletePlayerList.empty();
    $.each(data.players, function (index, value) {
        let playerRow = $("<tr/>");
        let nameCell = $("<td/>").text(value.name);
        let onlineCell = $("<td/>").text(moment(value.lastOnline).tz("UTC").format("D-MMM-YY HH:mm z"));
        let legacyDeckCell = $("<td/>").text(value.legacyDeckCount);
        let modernDeckCell = $("<td/>").text(value.modernDeckCount);
        let deletePlayerButton = value.activeGamesCount === 0 ? createButton({
            text: "Remove",
            class: "btn btn-outline-secondary btn-sm",
            confirm: "Are you sure you want to remove this player?"
        }, DS.deletePlayer, value.name) : "";
        let deleteCell = $("<td/>").append(deletePlayerButton);
        playerRow.append(nameCell, onlineCell, legacyDeckCell, modernDeckCell, deleteCell);
        deletePlayerList.append(playerRow);
    })

    let adminGameList = $("#adminGameList");
    let rollbackGamList = $("#rollbackGamesList");
    let endTurnList = $("#endTurnList");
    adminGameList.empty();
    rollbackGamList.empty();
    $.each(data.games, function (id, name) {
        adminGameList.append($("<option/>", {value: id, text: name}));
        endTurnList.append($("<option/>", {value: id, text: name}));
        rollbackGamList.append($("<option/>", {value: id, text: name}));
    })
    adminChangeGame();
    rollbackChangeGame();

    let idleGameList = $("#idleGameList");
    idleGameList.empty();
    $.each(data.idleGames, function (index, gameEntry) {
        let playerCount = Object.keys(gameEntry.idlePlayers).length;
        let firstPlayerRow = true;
        $.each(gameEntry.idlePlayers, function (key, value) {
            let row = $("<tr/>");
            if (firstPlayerRow) {
                let nameCell = $("<td/>").attr('rowspan', playerCount).text(gameEntry.gameName).on('click', function () {
                    doNav('g' + gameEntry.gameId);
                });
                let timestampCell = $("<td/>").attr('rowspan', playerCount).text(moment(gameEntry.gameTimestamp).tz("UTC").format("D-MMM-YY HH:mm z"));
                row.append(nameCell, timestampCell);
            }
            let playerCell = $("<td/>").text(key);
            let playerTimeCell = $("<td/>").text(moment(value).tz("UTC").format("D-MMM-YY HH:mm z"));
            row.append(playerCell, playerTimeCell);
            if (firstPlayerRow) {
                let endGameCell = $("<td/>").attr('rowspan', playerCount);
                let endGameButton = createButton({
                    text: "Close",
                    class: "btn btn-outline-secondary btn-sm",
                    confirm: "Are you sure you want to end this game?"
                }, DS.endGame, gameEntry.gameId);
                endGameCell.append(endGameButton);
                row.append(endGameCell);
                firstPlayerRow = false;
            }
            idleGameList.append(row);
        })
    })

    let siteNotesText = $("#siteNotesText");
    if (data.siteNotes !== lastReceivedSiteNotes && document.activeElement !== siteNotesText[0]) {
        lastReceivedSiteNotes = data.siteNotes;
        siteNotesText.val(data.siteNotes);
    }
}

function adminSaveSiteNotes() {
    DS.updateSiteNotes($("#siteNotesText").val(), {callback: processData, errorHandler: errorhandler});
}

function adminClearSiteNotes() {
    if (confirm("Clear the site notes?")) {
        DS.clearSiteNotes({callback: processData, errorHandler: errorhandler});
    }
}

function adminChangeGame() {
    let currentGame = $("#adminGameList").val();
    DS.getGamePlayers(currentGame, {callback: setPlayers, errorHandler: errorhandler});
}

function rollbackChangeGame() {
    let currentGame = $("#rollbackGamesList").val();
    DS.getGameTurns(currentGame, {callback: setRollbackTurns, errorHandler: errorhandler});
}

function rollbackGame() {
    let currentGame = $("#rollbackGamesList").val();
    let currentGameName = $("#rollbackGamesList option:selected").text();
    let currentTurn = $("#rollbackTurnsList").val();
    if (confirm("Are you sure you want to rollback to turn " + currentTurn + " for " + currentGameName)) {
        DS.rollbackGame(currentGame, currentTurn, {callback: processData, errorHandler: errorhandler});
    }
}

function setPlayers(data) {
    let adminReplacePlayerList = $("#adminReplacePlayerList");
    adminReplacePlayerList.empty();
    $.each(data, function (index, value) {
        let playerOption = $("<option/>", {value: value, text: value});
        adminReplacePlayerList.append(playerOption);
    })
}

function setRollbackTurns(data) {
    let rollbackTurnsList = $("#rollbackTurnsList");
    rollbackTurnsList.empty();
    $.each(data, function (index, value) {
        let rollbackTurnOption = $("<option/>", {value: value, text: value});
        rollbackTurnsList.append(rollbackTurnOption);
    })
}

function replacePlayer() {
    let currentGame = $("#adminGameList").val();
    let existingPlayer = $("#adminReplacePlayerList").val();
    let newPlayer = $("#adminReplacementList").val();
    DS.replacePlayer(currentGame, existingPlayer, newPlayer, {callback: processData, errorHandler: errorhandler});
}

function adminEndTurn() {
    let currentGame = $("#endTurnList").val();
    if (confirm("Are you sure you want to end turn for " + currentGame)) {
        DS.endTurn(currentGame, {callback: processData, errorHandler: errorhandler});
    }
}

function addRole() {
    let player = $("#adminPlayerList").val();
    let role = $("#adminRoleList").val();
    DS.setRole(player, role, true, {callback:processData});
}

// Lobby state
let _lobbyGames = [];
let _lobbyCurrentGame = null;
let _lobbyPlayers = [];
let _lobbyDecks = [];

function callbackLobby(data) {
    _lobbyGames = data.games || [];
    _lobbyPlayers = data.players || [];
    _lobbyDecks = data.decks || [];

    // Populate format dropdown in create panel
    let createFormat = $("#lobbyGameFormat");
    createFormat.empty();
    $.each(data.gameFormats, function (index, value) {
        createFormat.append($("<option/>", {value: value, text: value}));
    });

    // Player autocomplete for both create and detail invite inputs
    $("#lobbyInviteInput, #lobbyDetailInviteInput").autocomplete({
        source: _lobbyPlayers,
        change: function (event, ui) {
            if (ui.item === null) $(this).val("");
        }
    });

    // Render unified game list
    let list = $("#lobbyGameList").empty();
    $.each(_lobbyGames, function (index, game) {
        let visClass = game.visibility === "PUBLIC" ? "bg-success-subtle text-success-emphasis border border-success-subtle"
                                                    : "bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle";
        let relLabel = {OWNER: "Owner", REGISTERED: "Registered", INVITED: "Invited", OPEN: "Open"}[game.playerRelationship] || "";
        let relClass = {
            OWNER: "text-primary", REGISTERED: "text-success", INVITED: "text-warning-emphasis", OPEN: "text-muted"
        }[game.playerRelationship] || "text-muted";

        let registeredCount = game.registrations.filter(r => r.registered).length;
        let totalCount = game.registrations.length;
        let playerCount = totalCount > 0 ? `${registeredCount}/${totalCount} <i class="bi bi-person"></i>` : "";
        let countdown = game.visibility === "PUBLIC"
            ? `<small class="text-muted">closes ${moment().to(moment(game.created).add(5, 'days'))}</small>`
            : "";

        let item = $(`
            <a href="#" class="list-group-item list-group-item-action px-3 py-2">
                <div class="d-flex justify-content-between align-items-start">
                    <span class="fw-semibold text-break me-2">${game.name}</span>
                    <span class="badge ${visClass} text-nowrap">${game.visibility}</span>
                </div>
                <div class="d-flex justify-content-between align-items-center mt-1">
                    <span class="badge bg-secondary">${game.format}</span>
                    <small class="${relClass}">${relLabel}</small>
                </div>
                ${countdown || playerCount ? `<div class="d-flex justify-content-between align-items-center mt-1">
                    <span class="small text-muted">${playerCount}</span>
                    ${countdown}
                </div>` : ""}
            </a>
        `).on('click', function (e) {
            e.preventDefault();
            selectLobbyGame(game);
        });
        list.append(item);
    });

    // If a game was selected before refresh, re-select it by name to update detail panel
    if (_lobbyCurrentGame) {
        let refreshed = _lobbyGames.find(g => g.name === _lobbyCurrentGame.name);
        if (refreshed) {
            selectLobbyGame(refreshed);
        }
    }

    if (data.message) {
        let msg = $("#lobbyDetailMsg");
        msg.text(data.message).removeClass("d-none");
        setTimeout(() => msg.addClass("d-none"), 4000);
    }
}

function newLobbyGame() {
    _lobbyCurrentGame = null;
    $("#lobbyGameName").val("");
    $("#lobbyPendingInvites").empty();
    $("#lobbyCreateError").text("");
    toggleLobbyInviteSection();
    $("#lobbyCreateCol").removeClass("d-none");
    $("#lobbyDetailCol").addClass("d-none");
    $("#lobbyEmptyCol").addClass("d-none");
}

function toggleLobbyInviteSection() {
    let isPrivate = $("#lobbyPublicFlag").val() === "PRIVATE";
    $("#lobbyInviteSection").toggleClass("d-none", !isPrivate);
}

function addLobbyPendingInvite() {
    let name = $("#lobbyInviteInput").val().trim();
    if (!name) return;
    let existing = $("#lobbyPendingInvites li").map(function() { return $(this).data("player"); }).get();
    if (existing.includes(name)) return;
    let item = $(`<li class="list-group-item d-flex justify-content-between align-items-center py-1 px-2">
        <span>${name}</span>
        <button type="button" class="btn-close btn-sm" aria-label="Remove"></button>
    </li>`).data("player", name);
    item.find(".btn-close").on("click", function() { item.remove(); });
    $("#lobbyPendingInvites").append(item);
    $("#lobbyInviteInput").val("").autocomplete("close");
}

function doCreateLobbyGame() {
    let gameName = $("#lobbyGameName").val().trim();
    let publicFlag = $("#lobbyPublicFlag").val();
    let format = $("#lobbyGameFormat").val();
    if (!gameName) { $("#lobbyCreateError").text("Name is required."); return; }
    if (gameName.indexOf("'") > -1 || gameName.indexOf('"') > -1) {
        $("#lobbyCreateError").text("Name cannot contain ' or \" characters.");
        return;
    }
    let pendingInvites = $("#lobbyPendingInvites li").map(function() { return $(this).data("player"); }).get();
    DS.createGame(gameName, publicFlag, format, {
        callback: function(data) {
            processData(data);
            let newGame = (_lobbyGames || []).find(g => g.name === gameName);
            if (newGame) {
                selectLobbyGame(newGame);
                // Fire invites sequentially for private games
                if (publicFlag === "PRIVATE") {
                    pendingInvites.forEach(function(p) {
                        DS.invitePlayer(gameName, p, {callback: processData, errorHandler: errorhandler});
                    });
                }
            }
        },
        errorHandler: errorhandler
    });
    $("#lobbyGameName").val("");
    $("#lobbyPendingInvites").empty();
}

function selectLobbyGame(game) {
    _lobbyCurrentGame = game;

    // Header
    $("#lobbyDetailName").text(game.name);
    $("#lobbyDetailFormatBadge").text(game.format);
    let visEl = $("#lobbyDetailVisibilityBadge");
    if (game.visibility === "PUBLIC") {
        visEl.text("Public").removeClass("bg-secondary").addClass("bg-success");
    } else {
        visEl.text("Private").removeClass("bg-success").addClass("bg-secondary");
    }

    // Action buttons — all hidden first
    $("#lobbyDetailStartBtn, #lobbyDetailCloseBtn, #lobbyDetailJoinBtn, #lobbyDetailLeaveBtn").addClass("d-none");
    if (game.playerRelationship === "OWNER") {
        if (game.gameStatus === "Inviting") $("#lobbyDetailStartBtn").removeClass("d-none");
        $("#lobbyDetailCloseBtn").removeClass("d-none");
    } else if (game.playerRelationship === "OPEN") {
        $("#lobbyDetailJoinBtn").removeClass("d-none");
    } else if (game.playerRelationship === "REGISTERED" || game.playerRelationship === "INVITED") {
        $("#lobbyDetailLeaveBtn").removeClass("d-none");
    }

    // Player table
    let tbody = $("#lobbyDetailPlayerBody").empty();
    $.each(game.registrations, function (i, reg) {
        let statusIcon = reg.registered
            ? `<i class="bi bi-check-circle text-success"></i>`
            : `<i class="bi bi-hourglass text-muted"></i>`;
        let removeBtn = "";
        if (game.playerRelationship === "OWNER") {
            removeBtn = `<button class="btn btn-sm btn-outline-danger py-0 px-1 remove-invite-btn" data-player="${reg.player}"><i class="bi bi-x"></i></button>`;
        }
        let row = $(`<tr>
            <td>${reg.player}</td>
            <td class="text-center">${statusIcon}</td>
            <td class="text-end">${removeBtn}</td>
        </tr>`);
        row.find(".remove-invite-btn").on("click", function() {
            let p = $(this).data("player");
            DS.unInvitePlayer(_lobbyCurrentGame.name, p, {callback: processData, errorHandler: errorhandler});
        });
        tbody.append(row);
    });

    // Invite section (owner only)
    let inviteSection = $("#lobbyDetailInviteSection");
    if (game.playerRelationship === "OWNER") {
        inviteSection.removeClass("d-none");
        $("#lobbyDetailInviteInput").val("").autocomplete({
            source: _lobbyPlayers,
            change: function(e, ui) { if (!ui.item) $(this).val(""); }
        });
    } else {
        inviteSection.addClass("d-none");
    }

    // Deck registration section: show when the current player is in the registrations list
    // (covers INVITED/REGISTERED relationships, and also owners who invited themselves)
    let playerInRegistrations = game.registrations.some(r => r.player === player);
    let deckSection = $("#lobbyDetailDeckSection");
    if (playerInRegistrations) {
        deckSection.removeClass("d-none");
        let myReg = game.registrations.find(r => r.player === player);
        let registeredName = myReg && myReg.deckName ? myReg.deckName : null;
        $("#lobbyRegisteredDeckName").text(registeredName || "");

        // Populate deck dropdown filtered by game format
        let dropdown = $("#lobbyDeckDropdown");
        // Remove previous deck items (keep search input)
        dropdown.find("li:not(:first-child)").remove();
        $.each(_lobbyDecks, function(i, deck) {
            if (deck.gameFormats && deck.gameFormats.includes(game.format)) {
                let li = $(`<li><a class="dropdown-item" href="#">${deck.name}</a></li>`);
                li.find("a").on("click", function(e) {
                    e.preventDefault();
                    DS.registerDeck(_lobbyCurrentGame.name, deck.name, {callback: processData, errorHandler: errorhandler});
                });
                dropdown.append(li);
            }
        });

        // Show deck preview if registered
        if (registeredName) {
            DS.loadDeck(registeredName, {
                callback: function(deckData) {
                    if (deckData && deckData.selectedDeck) {
                        renderDeck(deckData.selectedDeck.deck, "#lobbyDeckPreview");
                        addCardTooltips("#lobbyDeckPreview");
                        $("#lobbyDeckPreviewSection").removeClass("d-none");
                    }
                },
                errorHandler: function() {}
            });
        } else {
            $("#lobbyDeckPreviewSection").addClass("d-none");
            $("#lobbyDeckPreview").empty();
        }
    } else {
        deckSection.addClass("d-none");
        $("#lobbyDeckPreviewSection").addClass("d-none");
        $("#lobbyDeckPreview").empty();
    }

    $("#lobbyDetailMsg").addClass("d-none");
    $("#lobbyDetailCol").removeClass("d-none");
    $("#lobbyCreateCol").addClass("d-none");
    $("#lobbyEmptyCol").addClass("d-none");
}

function exitLobbyDetail() {
    _lobbyCurrentGame = null;
    $("#lobbyDetailCol").addClass("d-none");
    $("#lobbyCreateCol").addClass("d-none");
    $("#lobbyEmptyCol").removeClass("d-none");
}

function filterLobbyDeckList() {
    let filter = $("#lobbyDeckSearch").val().toUpperCase();
    $("#lobbyDeckDropdown li:not(:first-child) a").each(function() {
        let txt = $(this).text().toUpperCase();
        $(this).closest("li").toggle(txt.includes(filter));
    });
}

function startLobbyGame() {
    if (!_lobbyCurrentGame || !confirm("Start Game?")) return;
    DS.startGame(_lobbyCurrentGame.name, {callback: processData, errorHandler: errorhandler});
}

function closeLobbyGame() {
    if (!_lobbyCurrentGame || !confirm("Close Game?")) return;
    DS.endGame(_lobbyCurrentGame.gameId, {callback: processData, errorHandler: errorhandler});
}

function joinLobbyGame() {
    if (!_lobbyCurrentGame) return;
    DS.invitePlayer(_lobbyCurrentGame.name, player, {callback: processData, errorHandler: errorhandler});
}

function leaveLobbyGame() {
    if (!_lobbyCurrentGame || !confirm("Leave Game?")) return;
    DS.unInvitePlayer(_lobbyCurrentGame.name, player, {callback: processData, errorHandler: errorhandler});
}

function inviteLobbyPlayer() {
    if (!_lobbyCurrentGame) return;
    let p = $("#lobbyDetailInviteInput").val().trim();
    if (!p) return;
    DS.invitePlayer(_lobbyCurrentGame.name, p, {callback: processData, errorHandler: errorhandler});
    $("#lobbyDetailInviteInput").val("");
}

function createTournament() {
    //read out Tournament Details
    let tourName = $("#tourName");
    let regStart = $("#regStart");
    let regEnd = $("#regEnd");
    let playStart = $("#playStart");
    let playEnd = $("#playEnd");
    let tourFormat = $("#tourFormat");
    let gameFormat = $("#gameFormat");
    let rules = new Array();
    $("#rulesDiv div label").each(function( index, rule ) {
        rules.push(rule.textContent);
    });
    let specRulesCon = $("#specRulesCon");
    let specRules = new Array();
    $("#specRulesDiv div label").each(function( index, specRule ) {
        specRules.push(specRule.textContent);
    });
    let numOfRounds = $("#numOfRounds");
    let reqId = $("#reqId");
    //create tournament
    let name = tourName.val();
    let originalName = $("#originalTourName").val();
    DS.createTournament(name, regStart.val(), regEnd.val(), playStart.val(), playEnd.val(), tourFormat.val(), gameFormat.val(), rules, specRulesCon.val(), specRules, numOfRounds.val(), reqId.val(), originalName,
        {callback: function(success) { callbackCreateTournament(success, name, originalName); }, errorHandler: errorhandler});
}

function callbackCreateTournament(success, name, originalName) {
    let msg = $("#tourMsg");
    if(success) {
        let regEnd = $("#regEnd").val();
        let playStart = $("#playStart").val();
        let playEnd = $("#playEnd").val();
        let isRename = originalName && originalName !== name;
        if (isRename) {
            // Update the existing list item instead of adding a duplicate
            let item = $('#tournamentAdminList .tournament-admin-entry[data-name="' + originalName + '"]');
            item.attr('data-name', name).find('span:first').text(name);
            let opt = $('#nameOfTournament option[value="' + originalName + '"]');
            opt.val(name).text(name);
        } else {
            addTournamentToAdminList(name, "EDIT", regEnd, playStart, playEnd);
        }
        $("#originalTourName").val(name);
        msg.text("Tournament saved").addClass("text-success").removeClass("text-warning");
        loadTournamentDetails(name);
    } else {
        msg.text("Tournament creation failed").addClass("text-warning").removeClass("text-success");
    }
}

const TOURNAMENT_STATUS_BADGES = {
    EDIT:       {cls: 'text-bg-warning',   label: 'Draft'},
    STARTING:   {cls: 'text-bg-secondary', label: 'Starting'},
    ACTIVE:     {cls: 'text-bg-success',   label: 'Active'},
    FINALISING: {cls: 'text-bg-info',      label: 'Finalising'},
    FINALS:     {cls: 'text-bg-danger',    label: 'Finals'},
    COMPLETE:   {cls: 'text-bg-dark',      label: 'Complete'}
};

function tournamentStatusBadge(status) {
    let b = TOURNAMENT_STATUS_BADGES[status] || TOURNAMENT_STATUS_BADGES.EDIT;
    return $('<span class="badge"/>').addClass(b.cls).text(b.label);
}

function setAdminListStatus(name, status) {
    let item = $('#tournamentAdminList .tournament-admin-entry').filter(function() { return $(this).attr('data-name') === name; });
    item.attr('data-status', status).data('status', status);
    item.find('.badge').replaceWith(tournamentStatusBadge(status));
}

function addTournamentToAdminList(name, status, regEnd, playStart, playEnd) {
    let badge = tournamentStatusBadge(status);
    let item = $('<li class="list-group-item d-flex justify-content-between align-items-center tournament-admin-entry" style="cursor:pointer">')
        .attr('data-name', name)
        .attr('data-status', status)
        .attr('data-reg-end', regEnd || '')
        .attr('data-play-start', playStart || '')
        .attr('data-play-end', playEnd || '')
        .on('click', function() { tournamentAdminClick(this); })
        .append($('<span>').text(name))
        .append(badge);
    $('#tournamentAdminList').prepend(item);
    // Keep hidden select in sync so existing callbacks continue to work
    if ($('#nameOfTournament option[value="' + name + '"]').length === 0) {
        $('#nameOfTournament').append($('<option>').val(name).text(name));
    }
}

function resetForm() {
    let tourName = $("#tourName");
    let regStart = $("#regStart");
    let regEnd = $("#regEnd");
    let playStart = $("#playStart");
    let playEnd = $("#playEnd");
    let rulesDiv = $("#rulesDiv");
    let specRulesCon = $("#specRulesCon");
    let specRulesDiv = $("#specRulesDiv");
    let numOfRounds = $("#numOfRounds");
    //clear Form
    tourName.val("");
    regStart.val("");
    regEnd.val("");
    playStart.val("");
    playEnd.val("");
    specRulesCon.val("");
    numOfRounds.val("");
    rulesDiv.empty();
    specRulesDiv.empty();
}

function loadTournamentDetails(name) {
    DS.loadTournamentDetails(name, {callback: callbackLoadTournamentDetails, errorHandler: errorhandler});
}

function loadTournament(name) {
    let sel = $("#nameOfTournament");
    if (sel.find(`option[value="${name}"]`).length === 0) {
        sel.append($("<option>").val(name).text(name));
    }
    sel.val(name);
    $("#tourTablesTitle").text(name);
    DS.tournamentAlreadyActive(name, {callback: callbackStatusTournament, errorHandler: errorhandler});
    resetTournamentManager();
    enterTourTablesMode();
}

function callbackStatusTournament(isActive) {
    let nameOfTournament = $("#nameOfTournament option:selected").text();
    if(isActive) {
        let nameOfTournament = $("#nameOfTournament option:selected").text();
        DS.gameAlreadyStarted(nameOfTournament, {callback: callbackSaveButton, errorHandler: errorhandler});
        DS.getFinalPlayers(nameOfTournament, {callback: loadFinalTable, errorHandler: errorhandler})
        showTablesReadOnly(nameOfTournament);
    } else {
        DS.getTournamentRounds(nameOfTournament, {
            callback: function(rounds) {
                callbackTournamentRounds(rounds);
                DS.getTournamentPlayers(nameOfTournament, {callback: callbackTableManager, errorHandler: errorhandler});
            },
            errorHandler: errorhandler
        });
        $("#saveFinal").addClass("d-none");
        $("#setFinalSeating").addClass("d-none");
        $("#saveTables").removeClass("d-none");
    }
}

function saveFinal() {
    let name = $("#nameOfTournament").val();
    DS.saveFinalSeating(name, currentFinalSeating(), {
        callback: function() { showTourMessage("Seating saved.", "success"); },
        errorHandler: tourActionErrorHandler
    });
}

function currentFinalSeating() {
    return $("#finalTable li").map(function() { return $(this).find("[data-player]").attr("data-player"); }).get();
}

function startSeeding() {
    let tournamentSelected = $("#nameOfTournament option:selected").text();
    if(!$("#finalSeeding-"+tournamentSelected.replace(/\s+/g, '')).is(":visible")){
       DS.loadFinalSeeding(tournamentSelected, { callback: callbackFinalSeeding, errorHandler: errorhandler});
    }
}

function startFinal() {
    let name = $("#nameOfTournament").val();
    let seating = currentFinalSeating();
    if (!confirm("Start the final for \"" + name + "\"?\n\nSeating: " + seating.join(", "))) return;
    // Save the seating shown, then start the final in that order
    DS.saveFinalSeating(name, seating, {
        callback: function() {
            DS.createFinalTable(name, {
                callback: function() { loadFinalsAdmin(name); },
                errorHandler: tourActionErrorHandler
            });
        },
        errorHandler: tourActionErrorHandler
    });
}

function callbackLoadTournamentDetails(data) {
    resetForm();
    let tourName = $("#tourName");
    let regStart = $("#regStart");
    let regEnd = $("#regEnd");
    let playStart = $("#playStart");
    let playEnd = $("#playEnd");
    let tourFormat = $("#tourFormat");
    let gameFormat = $("#gameFormat");
    let specRulesCon = $("#specRulesCon");
    let numOfRounds = $("#numOfRounds");
    let reqId = $("#reqId");
    let rulesDiv = $("#rulesDiv");
    let specRulesDiv = $("#specRulesDiv");

    tourName.val(data.name);
    $("#originalTourName").val(data.name);
    regStart.val(data.regStart);
    regEnd.val(data.regEnd);
    playStart.val(data.playStart);
    playEnd.val(data.playEnd);
    tourFormat.val(data.tourFormat);
    gameFormat.val(data.gameFormat);
    specRulesCon.val(data.specRulesCon);
    numOfRounds.val(data.numRounds);
    reqId.val(data.reqId)

    $.each(data.rules, function(index, rule) {
        addRule(rule, rulesDiv);
    });
    $.each(data.specRules, function(index, rule) {
        addRule(rule, specRulesDiv);
    });
    if (data.status === "EDIT") {
        $("#publishBtnContainer").show();
    } else {
        $("#publishBtnContainer").hide();
    }

    DS.getAllRegisteredPlayers(data.name, {
        callback: function(registrations) {
            let list = $("#tourRegisteredPlayers").empty();
            $.each(registrations || [], function(i, reg) {
                list.append($("<li/>").text(reg.player + (reg.vekn ? " (" + reg.vekn + ")" : "")));
            });
        },
        errorHandler: errorhandler
    });

    enterTourEditMode();
}

function callbackTournamentRounds(data) {
    let tourRounds = $("#tourRounds");
    tourRounds.empty();
    $.each(data, function (index, round) {
        let div = $("<div/>").attr("id","tourAllTables-"+round);
        let label = $("<span/>").addClass("h4").text("Round "+round)
            .append($("<i/>").addClass("bi bi-sort-numeric-down").on("click", () => sortPlayerVekn(round)))
            .append($("<i/>").addClass("bi bi-sort-alpha-down").on("click", () => sortPlayerNames(round)));
        let createTableButton = $("<button/>").attr("id", "createTable-"+round)
            .on('click', function () { createTable(round) })
            .addClass("btn btn-outline-secondary text-dark bg-info btn-sm mt-2 w-100")
            .text("Create Table");
        let divForPlayers = $("<div/>").attr("id","tourPlayer-"+round);
        let divForTables = $("<ol/>").addClass("card-body p-1 grid")
            .attr("id","tableTour-"+round)
            .css({"--bs-columns": "4", "--bs-gap": "0.5rem"})
            .css("list-style-position","inside")
        divForTables.sortable({
            handle: ".bi-grip-vertical",
            dropOnEmpty: true});
        div.append(label, createTableButton, divForPlayers, divForTables);
        tourRounds.append(div);
    });
}

function callbackTableManager(data) {
    $("#tourRounds div").each(function (index) {
        let roundNumber = parseInt(index)+1;
        let players = $("#"+"tourPlayer-"+roundNumber)
            .addClass("card-body p-1 grid sortable")
            .css({"--bs-columns": "4", "--bs-gap": "0.5rem"});
        players.empty();
        players.addClass("sortable"+roundNumber);
        players.sortable({
            connectWith: ".sortable"+roundNumber,
            handle: ".bi-grip-vertical",
            dropOnEmpty: true});
        $.each(data, function(index, reg) {
            let playerSpan = $("<span/>").attr("data-player", reg.player).text(reg.player);
            let veknSpan = $("<span/>").addClass("fw-bold").text(reg.vekn);
            let playerDiv = $("<div/>").addClass("d-flex flex-column").append(playerSpan, veknSpan);
            let listItem = $("<li/>")
                .addClass("border rounded p-2 border-secondary d-flex justify-content-between align-items-center")
                .attr("data-vekn", reg.vekn)
                .attr("data-player", reg.player)
                .append(playerDiv)
                .append("<i class='bi bi-grip-vertical'></i>");
            listItem.disableSelection();
            players.append(listItem);
        });
    })
}

function callbackTournamentAdmin(data) {
    let list = $('#tournamentAdminList');
    list.empty();
    let sel = $('#nameOfTournament');
    let current = sel.val();
    sel.empty();
    (data.tournaments || []).forEach(function(t) {
        let badge = tournamentStatusBadge(t.status);
        let item = $('<li class="list-group-item d-flex justify-content-between align-items-center tournament-admin-entry" style="cursor:pointer">')
            .attr('data-name', t.name)
            .attr('data-status', t.status)
            .attr('data-reg-end', t.registrationEndTime || '')
            .attr('data-play-start', t.startTime || '')
            .attr('data-play-end', t.endTime || '')
            .on('click', function() { tournamentAdminClick(this); })
            .append($('<span>').text(t.name))
            .append(badge);
        list.append(item);
        sel.append($('<option>').val(t.name).text(t.name));
    });
    if (current && sel.find(`option[value="${CSS.escape(current)}"]`).length > 0) {
        sel.val(current);
    }
}

function enterTourEditMode() {
    $("#tourEditCol").removeClass("d-none");
    $("#tourTablesCol").addClass("d-none");
}

function enterTourTablesMode() {
    $("#tourTablesCol").removeClass("d-none");
    $("#tourEditCol").addClass("d-none");
}

function exitTourMode() {
    $("#tourEditCol").addClass("d-none");
    $("#tourTablesCol").addClass("d-none");
}

function newTournament() {
    resetForm();
    $("#originalTourName").val("");
    $("#tourMsg").text("").removeClass("text-success text-warning");
    $("#publishBtnContainer").hide();
    enterTourEditMode();
}

function tournamentAdminClick(el) {
    let name = $(el).data("name");
    let status = $(el).data("status");
    let regEnd = new Date($(el).data("reg-end"));
    let playEnd = new Date($(el).data("play-end"));
    let now = new Date();

    if (status === "EDIT") {
        loadTournamentDetails(name);
    } else if (status === "STARTING") {
        if (now > regEnd) {
            loadTournament(name);
        } else {
            loadTournamentDetails(name);
        }
    } else if (status === "ACTIVE" || status === "FINALISING") {
        // The view follows the tournament's status, never the clock: tables stay closable until an
        // admin explicitly ends play and then starts the finals.
        loadTournamentReadOnly(name, status, $(el).data("play-end"));
    } else if (status === "FINALS") {
        loadFinalsAdmin(name);
    } else if (status === "COMPLETE") {
        loadCompleteAdmin(name);
    }
}

function publishTournament() {
    let name = $("#tourName").val();
    if (!name) return;
    if (!confirm("Publish \"" + name + "\"? Players will be able to see and register for this tournament.")) return;
    DS.publishTournament(name, {
        callback: function(success) {
            if (success) {
                $("#tourMsg").text("Tournament published").addClass("text-success").removeClass("text-warning");
                $("#publishBtnContainer").hide();
                setAdminListStatus(name, 'STARTING');
            } else {
                $("#tourMsg").text("Publish failed").addClass("text-warning").removeClass("text-success");
            }
        },
        errorHandler: errorhandler
    });
}

// ---------------------------------------------------------------------------
// Tournament admin: ACTIVE / FINALISING / FINALS / COMPLETE views
// ---------------------------------------------------------------------------

let _adminTour = {name: null, status: null};

function apiErrorText(err) {
    return String(err).replace(/^Error:\s*/, '').replace(/^\d{3}:\s*/, '');
}

function showTourMessage(text, kind) {
    $("#tourPhaseMsg")
        .removeClass("d-none alert-danger alert-success alert-info alert-warning")
        .addClass("alert-" + (kind || "info"))
        .text(text);
}

/** Shows why a tournament action was refused, instead of the global connection-lost handler. */
function tourActionErrorHandler(err) {
    if (/^(Error:\s*)?401/.test(String(err))) {
        errorhandler('401');
        return;
    }
    showTourMessage(apiErrorText(err), "danger");
}

function openAdminTournament(name, status) {
    let sel = $("#nameOfTournament");
    if (sel.find(`option[value="${CSS.escape(name)}"]`).length === 0) {
        sel.append($("<option>").val(name).text(name));
    }
    sel.val(name);
    $("#tourTablesTitle").text(name + " ").append(tournamentStatusBadge(status));
    _adminTour = {name: name, status: status};
    resetTournamentManager();
    enterTourTablesMode();
}

function loadTournamentReadOnly(name, status, playEnd) {
    openAdminTournament(name, status || "ACTIVE");
    _adminTour.playEnd = playEnd;
    renderRoundPhaseActions();
    refreshRoundSummary();
}

function refreshRoundSummary() {
    DS.getRoundSummary(_adminTour.name, {callback: callbackRoundSummaryReadOnly, errorHandler: tourActionErrorHandler});
}

function renderRoundPhaseActions(openCount) {
    let actions = $("#tourPhaseActions").empty();
    let name = _adminTour.name;
    if (_adminTour.status === "ACTIVE") {
        actions.append($("<button/>").addClass("btn btn-sm btn-outline-warning").text("End Play")
            .on("click", function() { endTournamentPlay(name); }));
    } else if (_adminTour.status === "FINALISING") {
        let summary = $("<span/>").addClass("small text-muted");
        if (openCount === undefined) summary.text("Checking open tables…");
        else if (openCount === 0) summary.text("All round tables are closed.");
        else summary.text(openCount + " round table(s) still open: time out each one, let a judge check the scores, then close it.");
        actions.append($("<button/>").addClass("btn btn-sm btn-outline-success").text("Start Finals")
            .prop("disabled", openCount !== 0)
            .on("click", function() { startTournamentFinals(name); }), summary);
    }
}

function endTournamentPlay(name) {
    let playEndValue = _adminTour.playEnd;
    let playEnd = playEndValue ? new Date(playEndValue) : null;
    let early = playEnd && new Date() < playEnd
        ? "\n\nPlay is scheduled to end on " + moment(playEnd).tz("UTC").format("D MMM YYYY") + ". This ends it now."
        : "";
    if (!confirm("End play for \"" + name + "\"?\n\nTables can no longer be recreated. Open tables are then timed out and closed before the finals." + early)) return;
    DS.endPlay(name, {
        callback: function() {
            setAdminListStatus(name, "FINALISING");
            loadTournamentReadOnly(name, "FINALISING", playEndValue);
        },
        errorHandler: tourActionErrorHandler
    });
}

function startTournamentFinals(name) {
    if (!confirm("Start the finals for \"" + name + "\"?\n\nRound results are now final. Next, choose and seed the finalists.")) return;
    DS.startFinals(name, {
        callback: function() {
            setAdminListStatus(name, "FINALS");
            loadFinalsAdmin(name);
        },
        errorHandler: tourActionErrorHandler
    });
}

function callbackRoundSummaryReadOnly(data) {
    let tourRounds = $("#tourRounds");
    tourRounds.empty();
    let tourName = _adminTour.name;
    let status = _adminTour.status;
    let openCount = 0;
    $.each(data, function(round, tables) {
        let label = $("<span/>").addClass("h4").text("Round " + round);
        let tableList = $("<div/>").addClass("row g-2 mt-1");
        $.each(tables, function(table, players) {
            let open = players.length > 0 && players[0].open;
            if (open) openCount++;
            let allDone = players.every(p => p.pool <= 0);
            let tableLabel = $("<div/>").addClass("fw-semibold mb-1 d-flex justify-content-between align-items-center")
                .append($("<span/>").text("Table " + table));
            if (!open) tableLabel.append($("<span/>").addClass("badge text-bg-secondary").text("Closed"));
            else if (allDone) tableLabel.append($("<span/>").addClass("badge text-bg-warning").text("Ready to close"));
            let playerTable = $("<table/>").addClass("table table-sm table-bordered mb-0");
            let thead = $("<thead/>").append(
                $("<tr/>").append(
                    $("<th/>").text("Player"),
                    $("<th/>").text("Pool"),
                    $("<th/>").text("VP"),
                    $("<th/>").text("GW")
                )
            );
            let tbody = $("<tbody/>");
            $.each(players, function(i, p) {
                let gwBadge = p.gw ? $("<span/>").addClass("badge text-bg-success").text("GW") : "";
                tbody.append($("<tr/>").append(
                    $("<td/>").text(p.name),
                    $("<td/>").text(open ? p.pool : "–"),
                    $("<td/>").text(p.vp),
                    $("<td/>").append(gwBadge)
                ));
            });
            playerTable.append(thead, tbody);
            let cardBody = $("<div/>").addClass("card p-2").append(tableLabel, playerTable);
            if (open && !allDone && status === "FINALISING") {
                cardBody.append($("<button/>")
                    .addClass("btn btn-sm btn-outline-warning mt-2 w-100")
                    .text("Time Out")
                    .on("click", function() { timeoutTournamentTable(tourName, round, table); }));
            }
            if (open && allDone) {
                cardBody.append($("<button/>")
                    .addClass("btn btn-sm btn-outline-danger mt-2 w-100")
                    .text("Close Table")
                    .on("click", function() { closeTournamentTable(tourName, round, table); }));
            }
            if (status === "ACTIVE") {
                cardBody.append($("<button/>")
                    .addClass("btn btn-sm btn-outline-danger mt-2 w-100")
                    .text("Recreate Table")
                    .on("click", function() { openRecreateTableModal(tourName, round, table); }));
            }
            tableList.append($("<div/>").addClass("col-lg-3 col-md-4 col-6").append(cardBody));
        });
        tourRounds.append($("<div/>").addClass("mb-3").append(label, tableList));
    });
    if (status === "FINALISING") renderRoundPhaseActions(openCount);
}

function timeoutTournamentTable(tourName, round, table) {
    if (!confirm("Time out Round " + round + " - Table " + table + "?\n\nSurviving players get ½ VP and are ousted. The table stays open so a judge can check and correct the scores before it is closed.")) return;
    DS.timeoutTable(tourName, round, table, {
        callback: function() {
            showTourMessage("Round " + round + " - Table " + table + " timed out. Check the scores in the game, then close the table.", "info");
            refreshRoundSummary();
        },
        errorHandler: tourActionErrorHandler
    });
}

function closeTournamentTable(tourName, round, table) {
    if (!confirm("Close Round " + round + " - Table " + table + " and record these VP/GW results?")) return;
    DS.closeTableGame(tourName, round, table, {
        callback: function() {
            showTourMessage("Round " + round + " - Table " + table + " closed.", "success");
            refreshRoundSummary();
        },
        errorHandler: tourActionErrorHandler
    });
}

function loadFinalsAdmin(name) {
    openAdminTournament(name, "FINALS");
    DS.getFinals(name, {
        callback: function(finals) {
            DS.gameAlreadyStarted(name, {
                callback: function(started) {
                    if (!finals.seeding || finals.seeding.length === 0) {
                        showFinalistSelection(name, []);
                    } else if (started) {
                        showFinalInProgress(name, finals);
                    } else {
                        showFinalPreparation(name, finals);
                    }
                },
                errorHandler: tourActionErrorHandler
            });
        },
        errorHandler: tourActionErrorHandler
    });
}

function showFinalistSelection(tourName, preselected) {
    $("#tourPhaseActions").empty();
    $("#saveFinal").addClass("d-none");
    $("#tourFinal").addClass("d-none");
    $("#finalSeeding").empty();
    DS.getStandings(tourName, {
        callback: function(standings) {
            let tourRounds = $("#tourRounds");
            tourRounds.empty();
            let heading = $("<p/>").addClass("mb-2").text("Select 5 players for the finals. They are seeded in standings order; you can adjust the seed order next.");
            let playerList = $("<div/>").attr("id", "finalistCheckboxes").addClass("mb-3");
            $.each(standings, function(i, s) {
                let id = "finalist-" + i;
                let labelText = s.rank + ". " + s.player
                    + (s.vekn ? " (" + s.vekn + ")" : "")
                    + " — " + s.gw + " GW, " + s.vp + " VP";
                let row = $("<div/>").addClass("form-check")
                    .append($("<input/>").addClass("form-check-input finalist-check").attr({type: "checkbox", id, value: s.player})
                        .prop("checked", (preselected || []).includes(s.player)))
                    .append($("<label/>").addClass("form-check-label").attr("for", id).text(labelText));
                playerList.append(row);
            });
            let saveBtn = $("<button/>").addClass("btn btn-success btn-sm").text("Save Finalists")
                .on("click", function() {
                    let selected = [];
                    $(".finalist-check:checked").each(function() { selected.push($(this).val()); });
                    if (selected.length !== 5) {
                        showTourMessage("Select exactly 5 players for the finals.", "warning");
                        return;
                    }
                    DS.saveFinal(tourName, selected, {
                        callback: function() { loadFinalsAdmin(tourName); },
                        errorHandler: tourActionErrorHandler
                    });
                });
            tourRounds.append(heading, playerList, saveBtn);
        },
        errorHandler: tourActionErrorHandler
    });
}

/** Sortable seed order (best seed first). It decides a tied final, so it can be corrected until the final is closed. */
function renderSeedOrder(name, seeding, note) {
    let list = $("<ol/>").addClass("list-group list-group-numbered").attr("id", "finalSeedOrder");
    seeding.forEach(function(player) {
        list.append($("<li/>").addClass("list-group-item d-flex justify-content-between align-items-center")
            .attr("data-player", player)
            .append($("<span/>").addClass("ms-2 me-auto").text(player))
            .append("<i class='bi bi-grip-vertical'></i>"));
    });
    list.sortable({handle: ".bi-grip-vertical"});
    let save = $("<button/>").addClass("btn btn-sm btn-outline-secondary").text("Save Seed Order")
        .on("click", function() {
            let order = list.children("li").map(function() { return $(this).attr("data-player"); }).get();
            DS.saveFinal(name, order, {
                callback: function() { showTourMessage("Seed order saved.", "success"); },
                errorHandler: tourActionErrorHandler
            });
        });
    let header = $("<div/>").addClass("card-header d-flex justify-content-between align-items-center")
        .append($("<span/>").addClass("fw-semibold").text("Seed order"), save);
    let body = $("<div/>").addClass("card-body p-2")
        .append($("<p/>").addClass("small text-muted mb-2").text(note), list);
    return $("<div/>").addClass("card mb-2").append(header, body);
}

function showFinalPreparation(name, finals) {
    $("#tourPhaseActions").empty().append(
        $("<button/>").addClass("btn btn-sm btn-outline-secondary").text("Change Finalists")
            .on("click", function() { showFinalistSelection(name, finals.seeding); }));
    $("#tourRounds").empty().append(renderSeedOrder(name, finals.seeding,
        "Best seed first. A tied final goes to the better seed."));
    $("#saveFinal").removeClass("d-none");
    DS.getFinalSeating(name, {callback: loadFinalTable, errorHandler: tourActionErrorHandler});
}

function showFinalInProgress(name, finals) {
    $("#finalStartedMsg").removeClass("d-none");
    $("#tourPhaseActions").empty().append(
        $("<button/>").addClass("btn btn-sm btn-danger").text("Close Final")
            .on("click", function() { closeTournamentFinal(name); }));
    let tourRounds = $("#tourRounds").empty();
    let summary = $("<div/>").addClass("card mb-2");
    tourRounds.append(summary, renderSeedOrder(name, finals.seeding,
        "Correct the seed order if needed: it decides a tied final."));
    DS.getFinalSummary(name, {
        callback: function(players) {
            let tbody = $("<tbody/>");
            $.each(players, function(i, p) {
                let seed = finals.seeding.indexOf(p.name) + 1;
                tbody.append($("<tr/>").append(
                    $("<td/>").text(i + 1),
                    $("<td/>").text(p.name),
                    $("<td/>").text(seed > 0 ? seed : "–"),
                    $("<td/>").text(p.pool),
                    $("<td/>").text(p.vp),
                    $("<td/>").append(p.gw ? $("<span/>").addClass("badge text-bg-success").text("Leading") : "")
                ));
            });
            let table = $("<table/>").addClass("table table-sm table-bordered mb-0").append(
                $("<thead/>").append($("<tr/>").append(
                    $("<th/>").text("Seat"), $("<th/>").text("Player"), $("<th/>").text("Seed"),
                    $("<th/>").text("Pool"), $("<th/>").text("VP"), $("<th/>").text(""))),
                tbody);
            summary.append(
                $("<div/>").addClass("card-header fw-semibold").text("Final table"),
                $("<div/>").addClass("card-body p-2").append(
                    $("<p/>").addClass("small text-muted mb-2").text("Live from the game. Closing the final records these VP; the leader wins."),
                    table));
        },
        errorHandler: tourActionErrorHandler
    });
}

function closeTournamentFinal(name) {
    if (!confirm("Close the final for \"" + name + "\"?\n\nThe VP currently in the game are recorded and the winner decided: most VP, a tie going to the better seed. This cannot be undone.")) return;
    DS.closeFinal(name, {
        callback: function() {
            setAdminListStatus(name, "COMPLETE");
            loadCompleteAdmin(name);
        },
        errorHandler: tourActionErrorHandler
    });
}

function loadCompleteAdmin(name) {
    openAdminTournament(name, "COMPLETE");
    let tourRounds = $("#tourRounds");
    DS.getFinals(name, {
        callback: function(finals) {
            DS.getStandings(name, {
                callback: function(standings) {
                    tourRounds.empty().append(renderFinalResult(finals), renderStandings(standings), renderCleanup(name));
                },
                errorHandler: tourActionErrorHandler
            });
        },
        errorHandler: tourActionErrorHandler
    });
}

function renderFinalResult(finals) {
    let card = $("<div/>").addClass("card mb-2").append($("<div/>").addClass("card-header fw-semibold").text("Final"));
    let body = $("<div/>").addClass("card-body p-2");
    if (!finals.results || finals.results.length === 0) {
        body.append($("<p/>").addClass("small text-muted mb-0").text("No final result recorded."));
    } else {
        let tbody = $("<tbody/>");
        $.each(finals.results, function(i, r) {
            let seed = (finals.seeding || []).indexOf(r.name) + 1;
            tbody.append($("<tr/>").append(
                $("<td/>").text(r.name),
                $("<td/>").text(seed > 0 ? seed : "–"),
                $("<td/>").text(r.vp),
                $("<td/>").append(r.gw ? $("<span/>").addClass("badge text-bg-success").text("Winner") : "")));
        });
        body.append($("<table/>").addClass("table table-sm table-bordered mb-0").append(
            $("<thead/>").append($("<tr/>").append($("<th/>").text("Player"), $("<th/>").text("Seed"), $("<th/>").text("VP"), $("<th/>").text(""))),
            tbody));
    }
    return card.append(body);
}

function renderStandings(standings) {
    let tbody = $("<tbody/>");
    $.each(standings, function(i, s) {
        tbody.append($("<tr/>").append(
            $("<td/>").text(s.rank), $("<td/>").text(s.player), $("<td/>").text(s.gw), $("<td/>").text(s.vp)));
    });
    return $("<div/>").addClass("card mb-2").append(
        $("<div/>").addClass("card-header fw-semibold").text("Standings"),
        $("<div/>").addClass("card-body p-2").append($("<table/>").addClass("table table-sm table-bordered mb-0").append(
            $("<thead/>").append($("<tr/>").append($("<th/>").text("Rank"), $("<th/>").text("Player"), $("<th/>").text("GW"), $("<th/>").text("VP"))),
            tbody)));
}

function renderCleanup(name) {
    let input = $("<input/>").attr({type: "text", autocomplete: "off", id: "cleanupConfirm"}).addClass("form-control form-control-sm");
    let button = $("<button/>").addClass("btn btn-sm btn-danger mt-2").text("Clean Up Tournament").prop("disabled", true);
    input.on("input", function() { button.prop("disabled", $(this).val() !== name); });
    button.on("click", function() {
        button.prop("disabled", true);
        DS.cleanupTournament(name, {
            callback: function() {
                $('#tournamentAdminList .tournament-admin-entry').filter(function() { return $(this).attr('data-name') === name; }).remove();
                $("#nameOfTournament option").filter(function() { return $(this).val() === name; }).remove();
                $("#tourRounds").empty();
                $("#tourPhaseActions").empty();
                $("#tourTablesTitle").text(name);
                showTourMessage("\"" + name + "\" has been archived and removed.", "success");
            },
            errorHandler: function(err) {
                button.prop("disabled", false);
                tourActionErrorHandler(err);
            }
        });
    });
    return $("<div/>").addClass("card border-danger mb-2").append(
        $("<div/>").addClass("card-header fw-semibold text-danger").text("Clean up"),
        $("<div/>").addClass("card-body p-2").append(
            $("<p/>").addClass("small mb-2").text("Writes an archive of the tournament (definition, seating, results, standings, decks and game history), then removes the tournament, its deck files and any game left over. This cannot be undone."),
            $("<label/>").addClass("form-label small").attr("for", "cleanupConfirm").append("Type ", $("<code/>").text(name), " to confirm:"),
            input, button));
}

function createTable(round) {
    let table = $("#"+"tableTour-"+round);
    let divRound = $("<li/>")
        .addClass("card-body border border-success p-1")
        .append("<i class='bi bi-grip-vertical'></i>");
    let label = $("<span/>").addClass("h5").text("Table").append($("<br/>"));
    let list = $("<ul/>").addClass("border list-group table-size-max table-size-min sortable"+round)
        .attr("round", round)
        .css("min-height","38px");
    list.sortable({
        connectWith: ".sortable"+round,
        handle: ".bi-grip-vertical",
        dropOnEmpty: true});
    let removeTable = removeTableButton(round, divRound, list)
    divRound.append(label, removeTable, list);
    table.append(divRound);
}

function addTournamentRule() {
    var ruleText = $("#ruleText");
    addRule(ruleText.val(), $("#rulesDiv"))
    ruleText.val("");
}

function addSpecTournamentRule() {
    let specRuleText = $("#specRuleText");
    addRule(specRuleText.val(), $("#specRulesDiv"))
    specRuleText.val("");
}

function addRule(rulesInput, rulesCon) {
    let ruleDiv =  $("<div/>");
    ruleDiv.addClass("border rounded m-1");
    let ruleLabel =  $("<label/>");
    ruleLabel.addClass("form-label m-1").text(rulesInput);
    let removeButton = $("<button/>");
    removeButton.text("Remove Rule");
    removeButton.addClass("btn btn-outline-secondary btn-sm mt-2 form-control m-1")
    removeButton.on('click', function () {
        ruleDiv.remove();
        removeButton.remove();
    });
    ruleDiv.append(ruleLabel).append(removeButton)
    rulesCon.append(ruleDiv);
}

function saveTables() {
    if (confirm("Are you sure you want to SAVE the Tournament Tables?")) {
        let tournamentSelected = $("#nameOfTournament option:selected").text();
        DS.resetTables(tournamentSelected);
        let rounds = {};
        $("#tourRounds ul[round]").each(function(index, ul) {
            let players = [];
            let round = $(ul).attr("round");
            let tableNumber = $(ul).closest("li").index() + 1;
            $(ul).find("li [data-player]").each(function(i, el) {
                let name = $(el).attr("data-player");
                if (name) players.push(name);
            });
            if (round) {
                if (!rounds[round]) rounds[round] = {};
                rounds[round][tableNumber] = players;
            }
        });
        DS.saveTables(tournamentSelected, rounds, {callback: processData, errorHandler: errorhandler});
        resetTournamentManager();
    }
}

function importTables() {
    if (!confirm("Import Tournament Tables from CSV? This replaces the current round/table assignments, and if the tournament has already started, existing tables/games for it will be deleted.")) {
        return;
    }
    let tournamentSelected = $("#nameOfTournament option:selected").text();
    let csvData = $("#importTablesCsv").val().trim();
    let errorDiv = $("#importTablesError");

    if (!csvData) {
        errorDiv.text("Please paste CSV data before importing.").removeClass("d-none");
        return;
    }
    errorDiv.addClass("d-none");

    DS.importTables(tournamentSelected, csvData, {
        callback: function() {
            bootstrap.Modal.getInstance(document.getElementById("importTablesModal")).hide();
            $("#importTablesCsv").val("");
            let msg = $("#importTablesMsg");
            msg.text("Tables imported successfully.").removeClass("d-none alert-danger").addClass("alert alert-success");
            setTimeout(function() { msg.addClass("d-none"); }, 4000);
            resetTournamentManager();
        },
        errorHandler: function(msg) {
            errorDiv.text("Import failed: " + msg).removeClass("d-none");
        }
    });
}

function openRecreateTableModal(tourName, round, table) {
    let gameName = tourName + ": Round " + round + " - Table " + table;
    $("#recreateTableModal").data({tourName, round, table, gameName});
    $("#recreateTableGameName, #recreateTableGameNameEcho").text(gameName);
    $("#recreateTableCsv").val("");
    $("#recreateTableConfirm").val("");
    $("#recreateTableSubmit").prop("disabled", true);
    $("#recreateTableError").addClass("d-none");
    new bootstrap.Modal(document.getElementById("recreateTableModal")).show();
}

$(document).on("input", "#recreateTableConfirm", function() {
    let expected = $("#recreateTableModal").data("gameName");
    $("#recreateTableSubmit").prop("disabled", $(this).val() !== expected);
});

function recreateTable() {
    let modalData = $("#recreateTableModal").data();
    let csvData = $("#recreateTableCsv").val().trim();
    let errorDiv = $("#recreateTableError");

    if (!csvData) {
        errorDiv.text("Please paste CSV data before recreating.").removeClass("d-none");
        return;
    }
    if ($("#recreateTableConfirm").val() !== modalData.gameName) {
        errorDiv.text("Confirmation text does not match.").removeClass("d-none");
        return;
    }
    errorDiv.addClass("d-none");

    DS.recreateTable(modalData.tourName, modalData.round, modalData.table, csvData, {
        callback: function() {
            bootstrap.Modal.getInstance(document.getElementById("recreateTableModal")).hide();
            DS.getRoundSummary(modalData.tourName, {callback: callbackRoundSummaryReadOnly, errorHandler: errorhandler});
        },
        errorHandler: function(msg) {
            errorDiv.text("Recreate failed: " + msg).removeClass("d-none");
        }
    });
}

function resetTournamentManager() {
    //reset
    let tourRounds = $("#tourRounds");
    tourRounds.empty();
    $("#saveTables").addClass("d-none");
    $("#saveFinal").addClass("d-none");
    $("#finalStartedMsg").addClass("d-none");
    $("#tourFinal").addClass("d-none");
    $("#tourPhaseActions").empty();
    $("#tourPhaseMsg").addClass("d-none").text("");
    $("#finalSeeding").empty();
}

function downloadCurrentTables() {
    let tournamentSelected = $("#nameOfTournament option:selected").text();
    DS.getRoundsForTournamentCsv(tournamentSelected, {callback: (data) => createCsvDownloadLink(data, 'rounds.csv'), errorHandler: errorhandler});
}
function showCurrentTables() {
    let tournamentSelected = $("#nameOfTournament option:selected").text();
    DS.getRoundsForTournament(tournamentSelected, {callback: callbackShowTables, errorHandler: errorhandler});
}

function callbackShowTables(data) {
    $.each(data, function (indexRound, round) {
        let players = $("#"+"tourPlayer-"+indexRound);
        players.empty();
        let tables = $("#"+"tableTour-"+indexRound);
        tables.empty();
        $.each(round, function (indexTable, table) {
            let divRound = $("<li/>").addClass("card-body border border-success p-1")
                .append("<i class='bi bi-grip-vertical'></i>");
            let label = $("<span/>").text("Table").addClass("h5").append($("<br/>"));
            let list = $("<ul/>").addClass("border list-group sortable"+indexRound)
                .attr("round", indexRound)
                .css("min-height","38px");
            list.sortable({
                connectWith: ".sortable"+indexRound,
                handle: ".bi-grip-vertical",
                dropOnEmpty: true});
            let removeTable = removeTableButton(indexRound, divRound, list)
            $.each(table, function(index, player) {
                let listItem = $("<li/>")
                    .addClass("border rounded p-2 border-secondary d-flex justify-content-between align-items-center");
                DS.getVekn(player.name, {callback: function setVeknId(veknId) {
                        let nameSpan = $("<span/>").attr("data-player", player.name).text(player.name);
                        let veknSpan = $("<span/>").addClass("fw-bold").text(veknId);
                        let playerDiv = $("<div/>").addClass("d-flex flex-column").append(nameSpan, veknSpan);
                        listItem.append(playerDiv).append("<i class='bi bi-grip-vertical'></i>");
                    }, errorHandler: errorhandler});
                listItem.disableSelection();
                list.append(listItem);
            });
            divRound.append(label, removeTable, list);
            tables.append(divRound);
            let tournamentSelected = $("#nameOfTournament option:selected").text();
            DS.getRegDelta(tournamentSelected, indexRound, {callback: callbackShowPlayers, errorHandler: errorhandler});
        })
    })
}

function loadFinalTable(data) {
    //show final tabel
    $("#tourFinal").removeClass("d-none");
    let final = $("#finalTable");
    final.empty();
    final.sortable({
                connectWith: ".sortableFinal",
                handle: ".bi-grip-vertical",
                dropOnEmpty: true});
    $.each(data, function(index, player) {
        let playerSpan = $("<span/>").attr("data-player", player.player).text(player.player);
        let veknSpan = $("<span/>").addClass("fw-bold").text(player.vekn);
        let playerDiv = $("<div/>").addClass("d-flex flex-column").append(playerSpan, veknSpan);
        let listItem = $("<li/>")
            .addClass("border rounded p-2 border-secondary d-flex justify-content-between align-items-center")
            .append(playerDiv)
            .append("<i class='bi bi-grip-vertical'></i>");
        listItem.disableSelection();
        final.append(listItem);
    });
}

function showTablesReadOnly(tourName) {
    DS.getRoundsForTournament(tourName, {callback: callbackShowTablesReadOnly, errorHandler: errorhandler});
}

function callbackShowTablesReadOnly(data) {
    let tourRounds = $("#tourRounds");
    tourRounds.empty();
    $.each(data, function (indexRound, round) {
        let label = $("<span/>").addClass("h4").text("Round " + indexRound);
        let tableList = $("<ol/>").addClass("card-body p-1 grid")
            .css({"--bs-columns": "4", "--bs-gap": "0.5rem"})
            .css("list-style-position", "inside");
        $.each(round, function (indexTable, table) {
            let tableLabel = $("<span/>").addClass("h5").text("Table " + indexTable).append($("<br/>"));
            let playerList = $("<ul/>").addClass("border list-group").css("min-height", "38px");
            $.each(table, function (index, playerEntry) {
                let listItem = $("<li/>").addClass("border rounded p-2 border-secondary");
                DS.getVekn(playerEntry.name, {callback: function(veknId) {
                    let nameSpan = $("<span/>").text(playerEntry.name);
                    let veknSpan = $("<span/>").addClass("fw-bold ms-2").text(veknId);
                    listItem.append(nameSpan, veknSpan);
                }, errorHandler: errorhandler});
                playerList.append(listItem);
            });
            tableList.append($("<li/>").addClass("card-body border border-success p-1").append(tableLabel, playerList));
        });
        tourRounds.append($("<div/>").append(label, tableList));
    });
}

function removeTableButton(indexRound, divRound, list) {
    return $("<button/>")
        .text("Remove Table")
        .addClass("btn btn-outline-secondary text-dark bg-warning btn-sm mt-1 mb-1")
        .on('click', function () {
            list.each(function(index, ul) {
                $("#"+"tourPlayer-"+indexRound).append($(ul).find("li"));
            })
            divRound.remove()
        });
}

function callbackShowPlayers(data) {
    $.each(data, function(index, round) {
        let players = $("#"+"tourPlayer-"+index)
            .addClass("card-body p-1 grid sortable")
            .css({"--bs-columns": "4", "--bs-gap": "0.5rem"});
        players.empty();
        players.addClass("sortable"+index);
        players.sortable({
            connectWith: ".sortable"+index,
            handle: ".bi-grip-vertical",
            dropOnEmpty: true});
        $.each(round, function(index, player) {
            let playerSpan = $("<span/>").attr("data-player", player.player).text(player.player);
            let veknSpan = $("<span/>").addClass("fw-bold").text(player.vekn);
            let playerDiv = $("<div/>").addClass("d-flex flex-column").append(playerSpan, veknSpan);
            let listItem = $("<li/>")
                .addClass("border rounded p-2 border-secondary d-flex justify-content-between align-items-center")
                .append(playerDiv)
                .append("<i class='bi bi-grip-vertical'></i>");
            listItem.disableSelection();
            players.append(listItem);
        })
    });
}

function createCsvDownloadLink(data, filename = 'export.csv') {
    const blob = new Blob([data], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

function callbackSaveButton(isStarted) {
    if(isStarted) {
        $("#finalStartedMsg").removeClass("d-none");
    } else {
        $("#saveFinal").removeClass("d-none");
    }
}

function createTournamentTables() {
    if (confirm("Are you sure you want to create the Tournament Tables?")) {
        let tournamentSelected = $("#nameOfTournament option:selected").text();
        let errorDiv = $("#createTablesError");
        errorDiv.addClass("d-none");
        DS.createTournamentTables(tournamentSelected, {
            callback: function() {
                setAdminListStatus(tournamentSelected, 'ACTIVE');
                resetTournamentManager();
            },
            errorHandler: function(msg) {
                errorDiv.text("Failed to create tables: " + msg).removeClass("d-none");
            }
        });
    }
}

function callbackFinalSeeding(data) {
    let tournamentSelected = $("#nameOfTournament option:selected").text();
    let activTournaments = $("#finalSeeding");
    let card = $("<div/>").addClass("card shadow mb-2").attr("id", "finalSeeding-"+tournamentSelected.replace(/\s+/g, ''));
    let header = $("<div/>").addClass("card-header bg-body-secondary")
        .append("<h5/>").text("Final Table Seeding - " + tournamentSelected);
    let finalSeeding = $("<div/>").addClass("card-body");
    let finalSeedingTable = $("<ol/>").attr("id", "finalSeedingTable-"+tournamentSelected.replace(/\s+/g, '')).addClass('border list-group');
    finalSeeding.append(finalSeedingTable);
    $.each(data, function(index, player) {
        DS.loadCrypt(tournamentSelected, player, {callback: function callbackCrypt(crypt) {
            DS.cryptCount(tournamentSelected, player, {callback: function callbackCryptCount(count) {
                let rank = index+1;
                let playerSpan = $("<span/>").addClass("fw-bold").text(player +" Rank: "+ rank);
                let countSpan = $("<span/>").text(" [" + count + "]");
                let listItem = $("<li/>")
                    .attr("data-rank", rank)
                    .attr("data-player", player)
                    .append(playerSpan)
                    .append(countSpan)
                    .addClass("border rounded p-2 border-secondary d-flex justify-content-between align-items-center");
                let ul = $("<ul/>").addClass("d-flex w-100 text-center justify-content-between");
                $.each(crypt, function(cardIndex, card) {
                    const cardLink = $("<a/>").text(card.name).attr("data-card-id", card.id).addClass("card-name");
                    let li = $("<li/>")
                        .addClass("list-group-item align-items-center p-2 shadow text-center w-100")
                        .append(cardLink);
                    ul.append(li);
                });
                listItem.append(ul);
                finalSeedingTable.append(listItem);
                addCardTooltips(listItem);
            }, errorHandler: errorhandler});
        }, errorHandler: errorhandler});
    });
    card.append(header).append(finalSeedingTable);
    activTournaments.append(card);
}

let _tournamentData = null;

function callbackTournament(data) {
    _tournamentData = data;
    let list = $("#playerTournamentList");
    list.empty();
    $("#openTourDetail").addClass("d-none");
    $("#finalsTourDetail").addClass("d-none");

    $.each(data.tournaments, function(index, tournament) {
        let registrationEnds = moment(tournament.registrationEndTime).tz("UTC");
        let badge = tournament.registered
            ? $("<span class='badge text-bg-success ms-2'>Registered</span>")
            : $("<span class='badge text-bg-secondary ms-2'>Open</span>");
        let item = $("<li/>")
            .addClass("list-group-item list-group-item-action d-flex justify-content-between align-items-center")
            .css("cursor", "pointer")
            .attr("data-type", "open")
            .attr("data-name", tournament.name)
            .append(
                $("<span/>").addClass("d-flex align-items-center")
                    .append($("<span/>").addClass("badge bg-secondary me-2").text(tournament.deckFormat))
                    .append($("<span/>").text(tournament.name))
                    .append(badge)
            )
            .append($("<small/>").addClass("text-muted").text("Closes " + moment().to(registrationEnds)))
            .on("click", function() { showOpenTournamentDetail(tournament, data); });
        list.append(item);
    });

    $.each(data.finalsInvites, function(index, tournament) {
        let item = $("<li/>")
            .addClass("list-group-item list-group-item-action d-flex justify-content-between align-items-center")
            .css("cursor", "pointer")
            .attr("data-type", "finals")
            .attr("data-name", tournament.name)
            .append(
                $("<span/>").addClass("d-flex align-items-center")
                    .append($("<span/>").addClass("badge text-bg-danger me-2").text("Finals"))
                    .append($("<span/>").text(tournament.name))
            )
            .on("click", function() { showFinalsTournamentDetail(tournament); });
        list.append(item);
    });

    if (list.children().length === 0) {
        list.append($("<li/>").addClass("list-group-item text-muted small").text("No tournaments available."));
    }
}

function showOpenTournamentDetail(tournament, data) {
    $("#finalsTourDetail").addClass("d-none");
    $("#playerTournamentList .list-group-item").removeClass("active");
    $(`#playerTournamentList [data-name="${tournament.name}"][data-type="open"]`).addClass("active");

    $("#openTourName").text(tournament.name);

    // Join / Leave button
    let joinBtn = $("#openTourJoinBtn").empty();
    if (data.veknLinked) {
        if (tournament.registered) {
            joinBtn.append(createButton({class: "btn btn-outline-secondary btn-sm", text: "Leave", confirm: "Leave Tournament?"}, DS.leaveTournament, tournament.name));
        } else {
            joinBtn.append(createButton({class: "btn btn-outline-secondary btn-sm", text: "Join"}, DS.joinTournament, tournament.name));
        }
    } else {
        joinBtn.append("<span class='badge bg-warning-subtle text-black'>Requires VEKN #</span>");
    }

    // Rules
    let rulesDiv = $("#openTourRules").empty();
    let registrationEnds = moment(tournament.registrationEndTime).tz("UTC");
    rulesDiv.append($("<p/>").addClass("text-muted small mb-1").text("Registration closes " + moment().to(registrationEnds)));
    if (tournament.rules && tournament.rules.length) {
        let ul = $("<ul/>");
        $.each(tournament.rules, function(i, r) { ul.append($("<li/>").text(r)); });
        rulesDiv.append($("<strong/>").text("Rules"), ul);
    }
    if (tournament.conditions) {
        let specUl = $("<ul/>");
        $.each(tournament.specialRules || [], function(i, r) { specUl.append($("<li/>").text(r)); });
        rulesDiv.append($("<strong/>").text("Special Rules: "), $("<span/>").text(tournament.conditions), specUl);
    }

    // Deck selection (only if registered)
    let deckSection = $("#openTourDeckSection");
    if (tournament.registered) {
        deckSection.removeClass("d-none");
        let reg = (data.registeredGames || []).find(g => g.name === tournament.name);
        let format = reg ? reg.format : tournament.deckFormat;
        $("#openTourDeckLabel").text(reg && reg.deck ? "Current deck: " + reg.deck.name : "No deck selected");

        let dropdownDiv = $("#openTourDeckDropdown").empty();
        let toggleBtn = $("<button/>")
            .addClass("btn btn-outline-secondary btn-sm dropdown-toggle")
            .attr({type: "button", "data-bs-toggle": "dropdown", "aria-expanded": "false", "data-bs-auto-close": "outside"})
            .text("Choose Deck");
        let dropdownMenu = $("<ul/>").addClass("dropdown-menu dropdown-menu-end").attr("data-name", tournament.name);
        $.each(data.decks || [], function(i, deck) {
            if (deck.gameFormats && deck.gameFormats.includes(format)) {
                dropdownMenu.append(
                    $("<li/>").append(
                        $("<a/>").addClass("dropdown-item").text(deck.name).on("click", function() {
                            DS.registerTournamentDeck(tournament.name, deck.name, {callback: processData, errorHandler: errorhandler});
                        })
                    )
                );
            }
        });
        dropdownDiv.append(toggleBtn, dropdownMenu);

        let deckPreview = $("#openTourDeckPreview").empty();
        if (reg && reg.deck) {
            renderDeck(reg.deck, "#openTourDeckPreview");
            addCardTooltips("#openTourDeckPreview");
        }
    } else {
        deckSection.addClass("d-none");
    }

    $("#openTourDetail").removeClass("d-none");
}

function showFinalsTournamentDetail(tournament) {
    $("#openTourDetail").addClass("d-none");
    $("#playerTournamentList .list-group-item").removeClass("active");
    $(`#playerTournamentList [data-name="${tournament.name}"][data-type="finals"]`).addClass("active");

    $("#finalsTourName").text(tournament.name + " — Finals");
    let seedingList = $("#finalsSeedingList").empty();
    $.each(tournament.finalsSeeding || [], function(i, player) {
        seedingList.append(
            $("<li/>").addClass("list-group-item d-flex justify-content-between align-items-center")
                .append($("<span/>").text(player))
        );
    });
    let seating = tournament.finalsSeating || [];
    $("#finalsSeatingInfo").toggleClass("d-none", seating.length === 0)
        .text(seating.length ? "Table seating: " + seating.join(", ") : "");

    $("#finalsTourDetail").removeClass("d-none");
}

function setImageTooltip() {
    profile.imageTooltipPreference = $("#imageTooltips").is(':checked');
    DS.setUserPreferences(profile.imageTooltipPreference, profile.notificationsEnabled, {callback: processData, errorHandler: errorhandler});
}

function setEdgeColor() {
    profile.edgeColor = $("#edgecolorpicker").val();
    DS.setEdgeColor(profile.edgeColor, {callback: processData, errorHandler: errorhandler});
}

function callbackProfile(data) {
    if (profile.email !== data.email)
        $('#profileEmail').val(data.email);
    if (profile.discordID !== data.discordID)
        $('#discordID').val(data.discordID);
    if (profile.veknId !== data.veknID)
        $("#veknID").val(data.veknID);
    if (profile.country !== data.country) {
        $("#profileCountry").val(data.country);
    }
    if (profile.updating) {
        let result = $('#profileUpdateResult');
        result.text('Done!');
        result.stop(true);
        result.css('opacity', 1);
        result.css('color', 'green');
        result.fadeTo(2000, 0);
    }
    $("#playerPreferences .form-check-input").prop("checked", false);
    if (data.imageTooltipPreference) {
        $("#imageTooltips").prop("checked", true);
    }

    $("#edgecolorpicker").val(data.edgeColor);

    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
        $("#enableNotifications").prop("disabled", true).closest(".form-check").attr("title", "Notifications are not supported in this browser.");
    } else if (data.notificationsEnabled) {
        $("#enableNotifications").prop("checked", true);
    }

    profile = data;
    profile.updating = false;

    $('#profilePasswordError').val('');
    $('#profileNewPassword').val('');
    $('#profileConfirmPassword').val('');
    updateNavUserDisplay();
}

// ---------------------------------------------------------------------------
// Web push notifications
// ---------------------------------------------------------------------------

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    return Uint8Array.from([...rawData].map(ch => ch.charCodeAt(0)));
}

function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        return Promise.resolve(null);
    }
    if (swRegistration) return Promise.resolve(swRegistration);
    return navigator.serviceWorker.register('/jol/sw.js')
        .then(function (registration) {
            swRegistration = registration;
            navigator.serviceWorker.addEventListener('message', function (event) {
                if (event.data && event.data.type === 'notification-navigate' && event.data.url) {
                    const path = event.data.url.replace(/^\/jol\//, '');
                    const parts = path.split('/');
                    const target = parts[0] === 'game' && parts[1] ? 'g' + decodeURIComponent(parts[1]) : (parts[0] || 'main');
                    doNav(target);
                }
            });
            return registration;
        })
        .catch(function (err) {
            console.warn('Service worker registration failed', err);
            return null;
        });
}

function subscribeToPush() {
    return registerServiceWorker().then(function (registration) {
        if (!registration) throw new Error('Push messaging is not supported in this browser.');
        return registration.pushManager.getSubscription().then(function (existing) {
            return existing || registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
            });
        });
    }).then(function (subscription) {
        const key = subscription.getKey ? subscription.getKey('p256dh') : null;
        const auth = subscription.getKey ? subscription.getKey('auth') : null;
        const subscriptionData = {
            endpoint: subscription.endpoint,
            key: key ? btoa(String.fromCharCode.apply(null, new Uint8Array(key))) : '',
            auth: auth ? btoa(String.fromCharCode.apply(null, new Uint8Array(auth))) : ''
        };
        return new Promise(function (resolve, reject) {
            DS.addSubscription(subscriptionData, {
                callback: function () { resolve(subscription); },
                errorHandler: function (err) { reject(new Error(err)); }
            });
        });
    });
}

function unsubscribeFromPush() {
    return registerServiceWorker().then(function (registration) {
        return registration ? registration.pushManager.getSubscription() : null;
    }).then(function (subscription) {
        if (!subscription) return null;
        const endpoint = subscription.endpoint;
        return subscription.unsubscribe().then(function () {
            return new Promise(function (resolve) {
                DS.removeSubscription(endpoint, {callback: resolve, errorHandler: resolve});
            });
        });
    });
}

function toggleNotifications() {
    const enabling = $("#enableNotifications").is(":checked");
    if (enabling) {
        if (!('Notification' in window)) {
            alert('Notifications are not supported in this browser.');
            $("#enableNotifications").prop("checked", false);
            return;
        }
        if (Notification.permission === 'denied') {
            alert('Notifications are blocked for this site in your browser settings.');
            $("#enableNotifications").prop("checked", false);
            return;
        }
        Notification.requestPermission().then(function (permission) {
            if (permission !== 'granted') {
                $("#enableNotifications").prop("checked", false);
                return;
            }
            subscribeToPush().then(function () {
                DS.setUserPreferences(profile.imageTooltipPreference, true, {callback: processData, errorHandler: errorhandler});
            }).catch(function (err) {
                console.error('Unable to subscribe to push notifications', err);
                $("#enableNotifications").prop("checked", false);
            });
        });
    } else {
        unsubscribeFromPush().finally(function () {
            DS.setUserPreferences(profile.imageTooltipPreference, false, {callback: processData, errorHandler: errorhandler});
        });
    }
}

function enableNotificationsFromBanner() {
    if (!('Notification' in window)) return;
    Notification.requestPermission().then(function (permission) {
        if (permission !== 'granted') return;
        subscribeToPush().then(function () {
            $("#enableNotifications").prop("checked", true);
            $("#notificationsBanner").addClass("d-none");
        }).catch(function (err) {
            console.error('Unable to subscribe to push notifications', err);
        });
    });
}

function dismissNotificationsBanner() {
    localStorage.setItem("notifications-banner-dismissed", "true");
    $("#notificationsBanner").addClass("d-none");
}

function checkNotificationBanner(notificationsEnabled, hasSubscriptions) {
    if (!notificationsEnabled || !hasSubscriptions || localStorage.getItem("notifications-banner-dismissed") === "true") {
        $("#notificationsBanner").addClass("d-none");
        return;
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        return;
    }
    registerServiceWorker().then(function (registration) {
        return registration ? registration.pushManager.getSubscription() : null;
    }).then(function (subscription) {
        $("#notificationsBanner").toggleClass("d-none", !!subscription);
    });
}

function enterEditMode() {
    $("#deckEditorCol").removeClass("d-none");
    $("#deckPreviewCol").addClass("d-none");
}

function exitEditMode() {
    $("#deckEditorCol").addClass("d-none");
    $("#deckPreviewCol").removeClass("d-none");
}

function filterDeckList() {
    let text = $("#deckTextFilter").val().toLowerCase();
    $("#decks .list-group-item").each(function () {
        let name = ($(this).data("name") || "").toLowerCase();
        let comment = ($(this).data("comment") || "").toLowerCase();
        $(this).toggle(!text || name.includes(text) || comment.includes(text));
    });
}

function callbackShowDecks(data) {
    let filter = $("#deckFilter");
    let validatorFormat = $("#validatorFormat");
    filter.empty();
    validatorFormat.empty();
    let currentFilter = data.deckFilter;
    filter.append(new Option("All", ""));
    $.each(data.tags, function (index, value) {
        let selected = currentFilter.includes(value);
        filter.append(new Option(value, value, selected, selected));
        validatorFormat.append(new Option(value, value, selected, selected));
    })
    selectDeckFilter();
    const deckText = $("#deckText");
    const deckErrors = $("#deckErrors");
    const deckPreview = $("#deckPreview");
    const deckSummary = $("#deckSummary");
    const deckName = $("#deckName");
    const deckValidation = $("#deckValidation");
    const deckValidationBadge = $("#deckValidationBadge");
    const deckValidationErrors = $("#deckValidationErrors");
    if (data.selectedDeck) {
        deckText.val(data.contents);
        deckSummary.empty();
        deckErrors.empty();
        deckValidationBadge.empty();
        deckValidationErrors.empty();
        deckSummary.text(data.selectedDeck['stats']['summary']);
        deckName.val(data.selectedDeck['deck']['name']);
        $("#deckPreviewTitle").text(data.selectedDeck['deck']['name'] || "Preview");
        const errors = data.selectedDeck.errors;
        if (errors && errors.length > 0) {
            deckValidation.removeClass("d-none");
            deckValidationBadge.append(
                $("<span/>").addClass("badge bg-warning-subtle text-warning-emphasis border border-warning-subtle")
                    .html('<i class="bi bi-exclamation-triangle me-1"></i>Invalid')
            );
            $.each(errors, function (i, error) {
                deckValidationErrors.append($("<div/>").text(error));
                deckErrors.append($("<div/>").text(error));
            });
        } else {
            deckValidation.removeClass("d-none");
            deckValidationBadge.append(
                $("<span/>").addClass("badge bg-success-subtle text-success-emphasis border border-success-subtle")
                    .html('<i class="bi bi-check-circle me-1"></i>Valid')
            );
        }
        renderDeck(data.selectedDeck.deck, "#deckPreview");
        addCardTooltips("#deckPreview");
    } else {
        deckText.val("");
        deckErrors.text("");
        deckPreview.empty();
        deckName.val("");
        $("#deckPreviewTitle").text("Preview");
        deckValidation.addClass("d-none");
    }
}

function selectDeckFilter() {
    let filter = $("#deckFilter").val();
    DS.filterDecks(filter, {callback: callbackFilterDecks, errorHandler: errorhandler});
}

function callbackFilterDecks(decks) {
    let deckList = $("#decks");
    deckList.empty();
    $.each(decks, function (index, deck) {
        const deckRow = $("<div/>").addClass("list-group-item list-group-item-action py-1 px-2")
            .data("name", deck.name).data("comment", deck.comments || "")
            .css("cursor", "pointer")
            .click(function () {
                exitEditMode();
                DS.loadDeck(deck.name, {callback: processData, errorHandler: errorhandler});
            });
        const deckName = $("<span/>").addClass("deck-name-link").text(deck.name);
        const deleteButton = $("<button/>").addClass("btn btn-sm btn-outline-secondary p-1").css("font-size", "0.6rem").html("<i class='bi-trash'></i>").click(function (event) {
            if (confirm("Delete deck?")) {
                DS.deleteDeck(deck.name, {callback: processData, errorHandler: errorhandler});
            }
            event.stopPropagation();
        });
        const nameGroup = $("<span/>").addClass("d-flex align-items-center gap-1").append(deckName);
        if (deck.deckFormat === 'LEGACY') {
            const legacyIcon = $("<i/>").addClass("bi bi-exclamation-triangle-fill text-warning")
                .attr("data-tippy-content", "Legacy format: not all features are available. Resave the deck to upgrade.");
            nameGroup.prepend(legacyIcon);
        }
        const nameRow = $("<div/>").addClass("d-flex justify-content-between align-items-center")
            .append(nameGroup)
            .append(deleteButton);
        deckRow.append(nameRow);
        if (deck.comments) {
            deckRow.append(
                $("<div/>").addClass("text-muted small text-truncate").text(deck.comments)
            );
        }
        deckList.append(deckRow);
    });
    tippy('[data-tippy-content]', {theme: 'light'});
    filterDeckList();
}

function callbackShowGameDeck(data) {
    renderDeck(data, "#gameDeck");
    addCardTooltips("#gameDeck");
}

function callbackMain(data) {
    if (data.loggedIn) {
        if (data.who && player) {
            const me = data.who.find(p => p.name === player);
            if (me && me.country && !profile.country) {
                profile.country = me.country;
                updateNavUserDisplay();
            }
        }
        renderOnline('onlinePlayers', data.who);
        renderGlobalChat(data.chat);
        renderMyGames("myGames", data.games);
        renderMyGames("tournamentGames", data.tournament);
        renderMyGames("oustedGames", data.ousted);
        if (data.notes) {
            $("#siteNotesContent").html(data.notes);
            $("#siteNotesPanel").removeClass("d-none");
        } else {
            $("#siteNotesPanel").addClass("d-none");
        }
        if (refresher) clearTimeout(refresher);
        if (!wsConnected) {
            refresher = setTimeout(() => DS.doPoll({callback: processData, errorHandler: errorhandler}), 5000);
        }
    } else {
        document.location = "/jol/";
    }
}

function renderDeck(data, div) {
    let render = $(div);
    render.empty();
    if (data.crypt) {
        if (div === "#gameDeck") {
            render.append($("<div/>").addClass("fw-semibold small text-muted mt-1 mb-1").text("Deck: " + data.name));
        }
        render.append($("<div/>").addClass("fw-semibold small text-muted mt-1").text("Crypt (" + data.crypt['count'] + ")"));
        const crypt = $("<ul/>").addClass("deck-list");
        let cards = data.crypt.cards;
        cards.sort((a,b) => a.name.localeCompare(b.name));
        $.each(cards, function (index, card) {
            const cardRow = $("<li/>");
            const cardLink = $("<a/>").text(card.name).attr("data-card-id", card.id).addClass("card-name");
            if (card.comments === "playtest") {
                cardLink.attr("data-secured", "true");
            }
            cardRow.append(card['count'] + " x ").append(cardLink);
            crypt.append(cardRow);
        })
        render.append(crypt);
    }
    if (data.library) {
        render.append($("<div/>").addClass("fw-semibold small text-muted mt-2").text("Library (" + data.library['count'] + ")"));
        $.each(data.library.cards, function (index, libraryCards) {
            render.append($("<div/>").addClass("fw-semibold small text-muted mt-1").text(libraryCards.type + " (" + libraryCards['count'] + ")"));
            const section = $("<ul/>").addClass("deck-list");
            let cards = libraryCards.cards;
            cards.sort((a,b) => a.name.localeCompare(b.name));
            $.each(cards, function (index, card) {
                const cardRow = $("<li/>");
                const cardLink = $("<a/>").text(card.name).attr("data-card-id", card.id).addClass("card-name");
                if (card.comments === "playtest") {
                    cardLink.attr("data-secured", "true");
                }
                cardRow.append(card['count'] + " x ").append(cardLink);
                section.append(cardRow);
            })
            render.append(section);
        })
    }
    if (div === "#gameDeck") {
        if (data.comments !== "") {
            let comments = $("<div/>")
                .addClass("border m-1 p-2 small text-muted")
                .append($("<span/>").text(data.comments));
            render.append(comments);
        }
    }
    if (div === "#deckPreview") {
        $("#deckComment").val(data.comments);
    }
}

function parseDeck() {
    const contents = $("#deckText").val();
    const deckName = $("#deckName").val();
    DS.parseDeck(deckName, contents, {callback: processData, errorHandler: errorhandler});
}

function newDeck() {
    $("#deckName").val("");
    $("#deckComment").val("");
    DS.newDeck({callback: function(data) { processData(data); enterEditMode(); }, errorHandler: errorhandler});
}

function saveDeck() {
    const deckName = $("#deckName").val();
    const contents = $("#deckText").val();
    const comment = $("#deckComment").val();
    if(deckName === "") {
        alert("Please enter a name for the deck");
        return;
    }
    DS.saveDeck(deckName, contents, comment, {
        callback: function(data) { exitEditMode(); processData(data); },
        errorHandler: errorhandler
    });
}

function validate() {
    const contents = $("#deckText").val();
    const validator = $("#validatorFormat").val();
    DS.validate(contents, validator, {callback: processData, errorHandler: errorhandler})
}

function doGlobalChat() {
    let chatInput = $("#globalChat");
    let chatLine = chatInput.val();
    chatInput.val('');
    if (chatLine === "") {
        return;
    }
    DS.chat(chatLine, {callback: processData, errorHandler: errorhandler});
}

function navigateOrInit(target) {
    // If navigating to main with no chat history loaded yet (e.g. initial load was on a game URL),
    // request full chat history via init:true so the history isn't blank.
    const needsInit = target === 'main' && $("#globalChatOutput").children().length === 0;
    if (needsInit) {
        DS.init(target, {callback: processData, errorHandler: errorhandler});
    } else {
        DS.navigate(target, {callback: processData, errorHandler: errorhandler});
    }
}

function doNav(target) {
    const urlPath = target.startsWith('g') ? 'game/' + encodeURIComponent(target.substring(1)) : target;
    history.pushState({target}, '', '/jol/' + urlPath);
    $('#navbarNavAltMarkup').collapse('hide'); //Collapse the navbar
    if (refresher) clearTimeout(refresher);
    scrollChat = true;
    $('#targetPicker').hide();
    navigateOrInit(target);
    return false;
}

function updateNavUserDisplay() {
    $('#navUserName').text(player || '');
    const country = profile && profile.country;
    const flagEl = $('#navUserFlag');
    flagEl.empty();
    if (country) {
        flagEl.html(`<span class="fi fi-${country.toLowerCase()} fis rounded-1"></span>`);
    } else {
        flagEl.html('<i class="bi bi-person-circle text-secondary"></i>');
    }
}

function renderButton(data) {
    let buttonsDiv = $("#buttons");
    $.each(data, function (i, value) {
        let key = value.split(":")[0];
        let label = value.split(":")[1];
        const keyPath = key.startsWith('g') ? 'game/' + encodeURIComponent(key.substring(1)) : key;
        let button = $("<a/>").addClass("nav-item nav-link").attr("href", "/jol/" + keyPath).text(label).click(key, function (e) {
            e.preventDefault();
            doNav(key);
        });
        if (game === label || currentPage.toLowerCase() === key.toLowerCase()) {
            button.addClass("active");
        }
        buttonsDiv.append(button);
    });
}

function renderGameButtons(data) {
    let buttonsDiv = $("#gameButtons");
    let newActivity = false;
    $.each(data, function (key, value) {
        let li = $("<li/>");
        const keyPath = key.startsWith('g') ? 'game/' + encodeURIComponent(key.substring(1)) : key;
        let button = $("<a/>").addClass("dropdown-item").attr("href", "/jol/" + keyPath).text(value).click(key, function (e) {
            e.preventDefault();
            doNav(key);
        });
        if (game === value || currentPage.toLowerCase() === key.toLowerCase()) {
            button.addClass("active");
        }
        li.append(button);
        buttonsDiv.append(li);
        $('#gameButtonsNav').show();
        if (value.indexOf('*') > -1) newActivity = true;
    });
    $('#myGamesLink').text('My Games' + (newActivity ? ' *' : ''));
}

function isScrolledToBottom(container) {
    let scrollTop = container.scrollTop();
    let maxScrollTop = container.prop("scrollHeight") - container.prop("clientHeight");
    return Math.abs(maxScrollTop - scrollTop) < 20;
}

function scrollBottom(container) {
    container.scrollTop(container.prop("scrollHeight") - container.prop("clientHeight"));
}

function renderGameChat(data) {
    if (data === null) {
        return;
    }
    let container = $("#gameChatOutput");
    // Only scroll to bottom if scrollbar is at bottom (has not been scrolled up)
    let scrollToBottom = isScrolledToBottom(container);
    $.each(data, function (index, line) {
        const parts = line.split('||', 3);
        const dateAndTime = parts[0].split(' ', 2);
        const date = dateAndTime[0];
        const time = dateAndTime[1];
        const playerSource = parts[1];
        const message = parts[2]
            .replaceAll("&#64;"+player, "<span style='background-color: #D4D7F9; color:black'>@"+player+"</span>")
            .replaceAll("&#64;All", "<span style='background-color: #D4D7F9; color:black'>@All</span>");
        let timestamp;
        if (date === gameChatLastDay)
            timestamp = time;
        else {
            gameChatLastDay = date;
            timestamp = date + ' ' + time;
        }
        let timeSpan = $("<span/>").text(timestamp).addClass('chat-timestamp');
        let playerLabel = playerSource === "null" ? '' : $("<b/>").text(playerSource);
        let lineElement = $('<p/>').addClass('chat').append(timeSpan, ' ', playerLabel, ' ', message);
        container.append(lineElement);
    });
    if (scrollToBottom)
        scrollBottom(container);
}

function scrollGlobalChat() {
    scrollBottom($("#globalChatOutput"));
    $("#newMessages").removeClass("d-flex").addClass("d-none");
    scrollChat = true;
}

function renderGlobalChat(data) {
    if (!data || data.length === 0) {
        return;
    }
    let container = $("#globalChatOutput");
    // Only scroll to bottom if scrollbar is at bottom (has not been scrolled up)

    if (container.children().length === 0) {
        scrollChat = false;
    }

    let isAtBottom = isScrolledToBottom(container);

    let onlySelfChat = true;

    $.each(data, function (index, chat) {
        if (globalChatLastTimestamp !== null && chat.timestamp <= globalChatLastTimestamp) {
            return;
        }

        let day = moment(chat.timestamp).tz("UTC").format("D MMMM");
        if (globalChatLastDay !== day) {
            let dayBreak = $('<div class="chat-day-break"><span class="chat-day-label">' + day + '</span></div>');
            container.append(dayBreak);
        }

        let timestamp = moment(chat.timestamp).tz("UTC").format("HH:mm");
        let userTimestamp = moment(chat.timestamp).tz(USER_TIMEZONE).format("D-MMM HH:mm z");
        let chatLine = $("<p/>").addClass("chat");
        let timeOutput = $("<span/>").text(timestamp).attr("title", userTimestamp).addClass('chat-timestamp');
        let playerLabel = globalChatLastPlayer === chat.player && globalChatLastDay === day ? "" : "<b>" + chat.player + "</b> ";
        //replace player name with colored player name
        let msg = chat.message
            .replaceAll("&#64;"+player, "<span class='chat-mention'>@"+player+"</span>")
            .replaceAll("&#64;All", "<span class='chat-mention'>@All</span>");
        let message = $("<span/>").html(" " + playerLabel + msg);

        if (chat.player !== player) {
            onlySelfChat = false;
        }

        chatLine.append(timeOutput).append(message);
        container.append(chatLine);
        globalChatLastPlayer = chat.player;
        globalChatLastDay = day;
        globalChatLastTimestamp = chat.timestamp;
    });
    addCardTooltips("#globalChatOutput");

    if (!isAtBottom && !onlySelfChat) {
        $("#newMessages").addClass("d-flex").removeClass("d-none");
    }

    if (isAtBottom || scrollChat) {
        scrollBottom(container);
        scrollChat = false;
    }
}

function renderMyGames(id, games) {
    let ownGames = $("#" + id);
    let countBadge = $("#" + id + "-count");
    ownGames.empty();
    countBadge.text(games.length);

    $.each(games, function (index, gameEntry) {
        let self = gameEntry.players[player];
        let pinged = self && self.pinged;
        let needsAttention = self && !self.current;

        let gameRow = $("<li/>")
            .addClass("list-group-item game-entry px-2 py-2")
            .on('click', function () { doNav("g" + gameEntry.gameId); });

        if (pinged) {
            gameRow.addClass("border-start border-3 border-danger");
        } else if (needsAttention) {
            gameRow.addClass("border-start border-3 border-primary-subtle");
        }

        let nameRow = $("<div/>").addClass("d-flex align-items-center justify-content-between");
        let title = $("<span/>").addClass("fw-bold text-break").text(gameEntry.name);
        if (pinged) {
            title.prepend($("<i/>").addClass("me-1 text-danger bi-exclamation-triangle"));
        } else if (needsAttention) {
            title.prepend($("<i/>").addClass("me-1 bi-bell"));
        }
        nameRow.append(title);
        if (gameEntry.turn) {
            nameRow.append($("<small/>").addClass("text-muted ms-2 text-nowrap").text(gameEntry.turn));
        }
        gameRow.append(nameRow);

        if ((id === "myGames" || id === "tournamentGames") && gameEntry.predator) {
            let pred = gameEntry.players[gameEntry.predator];
            let active = gameEntry.players[gameEntry.activePlayer];
            let prey = gameEntry.players[gameEntry.prey];
            let predName = pred ? pred.playerName : gameEntry.predator;
            let activeName = active ? active.playerName : gameEntry.activePlayer;
            let preyName = prey ? prey.playerName : gameEntry.prey;

            let seatRow = $("<div/>").addClass("d-flex align-items-center gap-1 text-muted small mt-1");
            seatRow.append($("<i/>").addClass("bi bi-arrow-left-short"));
            seatRow.append($("<span/>").text(predName));
            if (pred && pred.pinged) seatRow.append($("<i/>").addClass("bi-exclamation-triangle text-danger"));
            seatRow.append($("<span/>").addClass("mx-1 text-body-tertiary").text("·"));
            seatRow.append($("<strong/>").text(activeName));
            seatRow.append($("<span/>").addClass("mx-1 text-body-tertiary").text("·"));
            seatRow.append($("<span/>").text(preyName));
            if (prey && prey.pinged) seatRow.append($("<i/>").addClass("bi-exclamation-triangle text-danger"));
            seatRow.append($("<i/>").addClass("bi bi-arrow-right-short"));
            gameRow.append(seatRow);
        }

        ownGames.append(gameRow);
    });
}

function renderGameLink(gameEntry) {
    return $("<a/>").text(gameEntry.gameName).on('click', function () {
        doNav("g" + gameEntry.gameId);
    });
}

function renderOnline(div, who) {
    let container = $("#" + div);
    tippy.hideAll({duration: 0});
    container.empty();
    if (who === null) {
        return;
    }
    $("#online-users-header").text("Online (" + who.length + ")");
    $.each(who, function (index, playerEntry) {
        let lastOnline = moment(playerEntry.lastOnline).tz("UTC");
        let sinceLastOnline = moment.duration(moment().diff(lastOnline)).asMinutes();
        let flag = playerEntry.country
            ? `<span data-tippy-content="${regionNames.of(playerEntry.country)}" class="fi fi-${playerEntry.country.toLowerCase()} fis"></span>`
            : "";
        let admin = playerEntry.roles.includes('ADMIN') ? '<i data-tippy-content="Administrator" class="bi bi-star-fill text-warning"></i>' : "";
        let judge = playerEntry.roles.includes('JUDGE') ? '<i data-tippy-content="Judge" class="bi bi-person-raised-hand text-success"></i>' : "";
        let offline = sinceLastOnline > 60
            ? `<i data-tippy-content="Last Online: ${lastOnline.format('D-MMM HH:mm z')}" class="bi bi-clock-history text-muted"></i>`
            : "";
        let playerDiv = `<div class="online-player-row">
            ${flag}
            <span class="flex-grow-1 text-truncate">${playerEntry.name}</span>
            ${admin}${judge}${offline}
        </div>`;
        container.append(playerDiv);
    });

    tippy('[data-tippy-content]', { theme: 'light'});
}

function renderActiveGames(games) {
    let activeGames = $("#activeGames tbody");
    activeGames.empty();
    $.each(games, function (index, gameEntry) {
        let gameRow = $("<tr/>");
        let gameLink = $("<td/>").html(renderGameLink(gameEntry));
        let turn = $("<td/>").text(gameEntry.turn);
        let timestamp = $("<td/>").text(moment(gameEntry.timestamp).tz("UTC").format("D-MMM HH:mm z"));
        gameRow.append(gameLink, turn, timestamp);
        activeGames.append(gameRow);
    });
}

function renderTournamentGames(games) {
    let tournamentGames = $("#tournamentGames tbody");
    tournamentGames.empty();
    $.each(games, function (index, gameEntry) {
        let gameRow = $("<tr/>");
        let gameLink = $("<td/>").html(renderGameLink(gameEntry));
        let turn = $("<td/>").text(gameEntry.turn);
        let timestamp = $("<td/>").text(moment(gameEntry.timestamp).tz("UTC").format("D-MMM HH:mm z"));
        gameRow.append(gameLink, turn, timestamp);
        tournamentGames.append(gameRow);
    });
}

let pastGamesData = [];

function renderPastGames(history) {
    pastGamesData = Array.isArray(history) ? history.slice() : [];
    renderPastGamesList();
}

function filterPastGames() {
    renderPastGamesList();
}

function pgEl(tag, cls, text) {
    let el = $(document.createElement(tag));
    if (cls) el.attr("class", cls);
    if (text != null) el.text(String(text));
    return el;
}

function pastGameParts(name) {
    let m = /^(.*): Round (\d+) - Table (\d+)$/.exec(name || "");
    if (m) {
        return {tournament: true, title: m[1], sub: "Round " + m[2] + " · Table " + m[3]};
    }
    return {tournament: false, title: name || "Unnamed game", sub: ""};
}

function renderPastGamesList() {
    let list = $("#pastGamesList");
    list.empty();

    let query = String($("#pastGamesFilter").val() || "").trim().toLowerCase();
    let sort = String($("#pastGamesSort").val() || "newest");

    let endedValue = e => {
        let m = moment(e.ended, moment.ISO_8601);
        return m.isValid() ? m.valueOf() : 0;
    };
    let topVp = e => (e.results || []).reduce((mx, r) => Math.max(mx, +r.victoryPoints || 0), 0);

    let games = pastGamesData.slice();
    if (sort === "oldest") {
        games.sort((a, b) => endedValue(a) - endedValue(b));
    } else if (sort === "vp") {
        games.sort((a, b) => topVp(b) - topVp(a));
    } else if (sort === "players") {
        games.sort((a, b) => (b.results || []).length - (a.results || []).length);
    }

    let shown = 0;
    games.forEach(function (entry) {
        if (query) {
            let haystack = [entry.name]
                .concat((entry.results || []).map(r => r.playerName))
                .concat((entry.results || []).map(r => r.deckName))
                .filter(Boolean).join(" ").toLowerCase();
            if (haystack.indexOf(query) === -1) return;
        }
        list.append(buildPastGameCard(entry));
        shown++;
    });

    if (pastGamesData.length === 0) {
        list.append(pgEl("div", "pg-list__empty text-body-secondary text-center py-5",
            "No completed games yet."));
    } else if (shown === 0) {
        list.append(pgEl("div", "pg-list__empty text-body-secondary text-center py-5",
            "No games match your filter."));
    }

    $("#pastGamesCount").text(
        query && pastGamesData.length
            ? shown + " of " + pastGamesData.length + " games"
            : pastGamesData.length + (pastGamesData.length === 1 ? " game" : " games")
    );

    tippy("#pastGamesList [data-tippy-content]", {theme: "light"});
}

function buildPastGameCard(entry) {
    let parts = pastGameParts(entry.name);
    let results = (entry.results || []).slice().sort((a, b) =>
        (Number(b.gameWin) - Number(a.gameWin)) ||
        ((+b.victoryPoints || 0) - (+a.victoryPoints || 0)) ||
        String(a.playerName || "").localeCompare(String(b.playerName || "")));

    let endM = moment(entry.ended, moment.ISO_8601);
    let startM = moment(entry.started, moment.ISO_8601);

    let card = pgEl("div", "pg-card");

    let head = pgEl("div", "pg-card__head").appendTo(card);
    let titleRow = pgEl("div", "d-flex align-items-start justify-content-between gap-2").appendTo(head);
    let title = pgEl("div", "pg-card__title").appendTo(titleRow);
    title.append(pgEl("span", null, parts.title));
    if (parts.sub) title.append(pgEl("span", "pg-card__sub", " · " + parts.sub));
    pgEl("span",
        "badge pg-card__badge " + (parts.tournament ? "text-bg-primary" : "text-bg-secondary"),
        parts.tournament ? "Tournament" : "Casual").appendTo(titleRow);

    let meta = pgEl("div", "pg-card__meta").appendTo(head);
    let ended = pgEl("span", null, endM.isValid() ? "ended " + endM.fromNow() : "ended " + (entry.ended || "unknown"));
    if (endM.isValid()) ended.attr("data-tippy-content", endM.tz("UTC").format("D MMM YYYY, HH:mm [UTC]"));
    meta.append(ended);
    if (endM.isValid() && startM.isValid() && endM.isAfter(startM)) {
        meta.append(pgEl("span", null, " · lasted " + endM.from(startM, true)));
    }
    meta.append(pgEl("span", null, " · " + results.length + (results.length === 1 ? " player" : " players")));

    let playersBox = pgEl("div", "pg-players").appendTo(card);
    results.forEach(function (r, i) {
        let vp = +r.victoryPoints || 0;
        let isWinner = !!r.gameWin;
        let rowClass = "pg-player";
        if (isWinner) rowClass += " pg-player--winner";
        else if (vp === 0) rowClass += " pg-player--zero";
        let row = pgEl("div", rowClass).appendTo(playersBox);

        if (isWinner) {
            pgEl("i", "bi bi-trophy-fill pg-player__rank pg-player__rank--win").appendTo(row);
        } else {
            pgEl("span", "pg-player__rank", i + 1).appendTo(row);
        }

        let main = pgEl("div", "pg-player__main").appendTo(row);
        pgEl("span", "pg-player__name", r.playerName || "—").appendTo(main);
        let deck = r.deckName && r.deckName !== "-- no deck name --" ? r.deckName : "";
        if (deck) {
            pgEl("span", "pg-player__deck", deck).attr("title", deck).appendTo(main);
        } else {
            pgEl("span", "pg-player__deck pg-player__deck--empty", "no deck recorded").appendTo(main);
        }

        let score = pgEl("span", "pg-player__score").appendTo(row);
        if (vp > 0) score.append(pgEl("span", "pg-vp", vp + " VP"));
        if (isWinner) score.append(pgEl("span", "pg-gw", "GW"));
        if (vp === 0 && !isWinner) score.append(pgEl("span", "pg-player__none", "–"));
    });

    return card;
}

function wsJoinGame(gameId) {
    if (ws && ws.readyState === WebSocket.OPEN && gameId) {
        ws.send(JSON.stringify({type: 'join', game: gameId}));
    }
}

function wsLeaveGame(gameId) {
    if (ws && ws.readyState === WebSocket.OPEN && gameId) {
        ws.send(JSON.stringify({type: 'leave', game: gameId}));
    }
}

function navigate(data) {
    if (data.target !== currentPage) {
        // Leave current game room before switching pages
        if (currentPage === 'game' && game) wsLeaveGame(game);
        $("#" + currentPage).hide();
        $("#" + data.target).show();
        currentPage = data.target;
    }
    const prevGame = game;
    game = data.game;
    if (currentPage === 'game') {
        // Leave the old game room if switching games on the same page
        if (prevGame && prevGame !== game) wsLeaveGame(prevGame);
        // Join the new game room so the server sends targeted notifications
        if (game && game !== prevGame) wsJoinGame(game);
    }
    $("#buttons").empty();
    $('#gameButtons').empty();
    // Always hide the My Games item to start.
    // Will be shown if necessary.
    $('#gameButtonsNav').hide();
    $('#titleLink').text(TITLE + (data.chats ? ' *' : ''));
    if (data.player === null) {
        $('#userMenu').addClass('d-none');
        $("#gameRow").hide();
        player = null;
    } else {
        renderButton(data.buttons);
        renderGameButtons(data.gameButtons);
        $('#userMenu').removeClass('d-none');
        $("#gameRow").show();
        player = data.player;
        updateNavUserDisplay();
        checkNotificationBanner(data.notificationsEnabled, data.hasSubscriptions);
    }
    $("#message").html(data.message)
    let timestamp = moment(data.stamp).tz("UTC").format("D-MMM HH:mm z");
    let userTimestamp = moment(data.stamp).tz(USER_TIMEZONE).format("D-MMM HH:mm z");
    $('#timeStamp').text(timestamp).attr("title", userTimestamp);
    renderDesktopViewButton();
}

function refreshState(force) {
    DS.getState(game, force, {callback: processData, errorHandler: errorhandler});
}

function doToggle(tag) {
    if (document.getElementById(tag)) {
        new bootstrap.Collapse('#' + tag);
    }
}

function doShowDeck() {
    if ($("#gameDeck").html() === "")
        DS.getGameDeck(game, {callback: callbackShowGameDeck, errorHandler: errorhandler});
}

function doEndTurn() {
    if (confirm("Are you sure you want to end your turn?")) {
        DS.endPlayerTurn(game, {callback: processData, errorHandler: errorhandler});
    }
    return false;
}

function doSubmit(event) {
    const phaseSelect = $("#phase");
    const commandInput = $("#command");
    const chatInput = $("#chat");
    const pingSelect = $("#ping");

    let phase = phaseSelect.val() || null;
    let ping = pingSelect.val() || null;
    const command = commandInput.val();
    const chat = chatInput.val();
    if (!command && !chat && !phase) return false;
    commandInput.val("");
    chatInput.val("");
    pingSelect.val("");
    const submitBtn = $("#gameSubmit").prop("disabled", true);
    DS.submitForm(game, phase, command, chat, ping, {
        callback: (data) => { submitBtn.prop("disabled", false); processData(data); },
        errorHandler: (err, ex) => { submitBtn.prop("disabled", false); errorhandler(err, ex); }
    });
    return false;
}

function sendChat(message) {
    DS.submitForm(game, null, '', message, null, {callback: processData, errorHandler: errorhandler});
    $('#quickChatModal').modal('hide');
    return false;
}

function sendCommand(command, message = '') {
    DS.submitForm(game, null, command, message, null, {callback: processData, errorHandler: errorhandler});
    $('#quickCommandModal').modal('hide');
    return false;
}

function sendGlobalNotes() {
    DS.updateGlobalNotes(game, $("#globalNotes").val(), {errorHandler: errorhandler});
    return false;
}

function sendPrivateNotes() {
    DS.updatePrivateNotes(game, $("#privateNotes").val(), {errorHandler: errorhandler});
    return false;
}

function toggleChat() {
    $("#gameChatCard").toggleClass("d-none");
    $("#historyCard").toggleClass("d-none");
    if ($("#gameHistory").children().length === 0) {
        getHistory();
    }
}

function toggleNotes() {
    $("#notesCard").toggleClass("d-none");
    $("#gameDeckCard").toggleClass("d-none");
    if ($("#gameDeck").children().length === 0) {
        doShowDeck();
    }
}

function loadGame(data) {
    // //Reset on game change
    const gameTitle = $("#gameTitle");
    if (gameTitle.text() !== data.name) {
        $("#ping").empty();
        gameChatLastDay = null;
    }
    gameTitle.text(data.name);
    $("#gameLabel").text(data.label);

    // Phases
    let phaseSelect = $("#phase");
    let endTurn = $("#endTurn");
    if (data.phases.length > 0) {
        phaseSelect.empty();
        phaseSelect.prop('disabled', false);
        endTurn.prop('disabled', false);
        data.phases.forEach(p => phaseSelect.append(new Option(p, p)));
        if (data.phase) {
            phaseSelect.val(data.phase);
        }
    }

    let chat = $("#chat");
    let command = $("#command");
    let gameChatOutput = $("#gameChatOutput");
    let gameHistory = $("#gameHistory");
    let gameDeck = $("#gameDeck");
    let privateNotes = $("#privateNotes");
    let playerControls = $(".player-only");
    let globalNotes = $("#globalNotes");
    let controlGrid = $(".control-grid");
    let chatControls = $(".can-chat");

    // Chat Log
    if (data.resetChat) {
        gameChatOutput.empty();
        gameHistory.empty();
        gameDeck.empty();
        globalNotes.val("");
        privateNotes.val("");
        chat.empty();
        command.empty();
        lastReceivedGlobalNotes = null;
        lastReceivedPrivateNotes = null;
        gameChatLastDay = null;
        // initial state for cards
        $(".panel-default").removeClass("d-none");
        $(".panel-secondary").addClass("d-none");

        // initial state for controls
        playerControls.addClass("d-none").prop('disabled', true);
        chatControls.prop('disabled', true);
        globalNotes.prop('disabled', true);
        controlGrid.addClass("spectator");
    }
    const fetchFullLog = false;

    // enable chat controls if judge or player
    if (data.player || data.judge) {
        globalNotes.prop('disabled', false);
        chatControls.prop('disabled', false);
    }

    // If playing enable player controls
    if (data.player) {
        playerControls.removeClass("d-none").prop('disabled', false);
        controlGrid.removeClass("spectator");
    }

    // if not the current player disable phase select and end turn
    if (player !== data.currentPlayer) {
        phaseSelect.prop('disabled', true);
        endTurn.prop('disabled', true);
    }

    //If we're missing any messages from the log, skip adding this batch and
    //get a full refresh from server to prevent new messages appearing in the
    //past, where they are likely to be missed.
    if (data.turn.length > 0 && !fetchFullLog) {
        renderGameChat(data.turn);
        addCardTooltips("#gameChatOutput");
    }

    // Global Notes — only update from server if the value has changed since we last received it,
    // and the user doesn't currently have the field focused (typing in progress).
    if (data.globalNotes && data.globalNotes !== lastReceivedGlobalNotes
            && document.activeElement !== globalNotes[0]) {
        lastReceivedGlobalNotes = data.globalNotes;
        globalNotes.val(data.globalNotes);
    }

    // Same guards for private notes.
    if (data.privateNotes && data.privateNotes !== lastReceivedPrivateNotes
            && document.activeElement !== privateNotes[0]) {
        lastReceivedPrivateNotes = data.privateNotes;
        privateNotes.val(data.privateNotes);
    }

    if (data.turns.length > 0) {
        const turnSelect = $("#historySelect");
        turnSelect.empty();
        data.turns.slice(1).forEach(turn => turnSelect.append(new Option(turn, turn)));
    }

    // Render state
    if (data.state !== null) {
        $("#state").html(data.state);
        addCardTooltips("#state");
    }

    // Pings
    if (data.ping !== null) {
        let pingSelect = $("#ping");

        //+1 for the empty option
        if (pingSelect.children('option').length !== data.ping.length + 1) {
            pingSelect.empty();
            pingSelect.append(new Option("", ""));
            $.each(data.ping, function (index, value) {
                let option = new Option(value, value);
                pingSelect.append(option);
            });
        }
    }

    $.each(data.pinged, function (index, pinged) {
        $(`.player[data-player='${pinged}']`).find(".pinged").removeClass("d-none");
    });

    // Render hand
    if (data.hand !== null) {
        let hand = $("#hand");
        hand.html(data.hand);
        $("#handHeader").text("Hand ("+hand.find("li").length+")");
        addCardTooltips("#hand");
    }

    // Setup polling — immediate if log is incomplete, fallback timer when WebSocket is not connected
    if (refresher) clearTimeout(refresher);
    if (fetchFullLog) {
        refreshState(true);
    } else if (!wsConnected && data.refresh > 0) {
        refresher = setTimeout(() => refreshState(false), data.refresh);
    }

}

function addCardTooltips(parent) {
    const linkSelector = `${parent} a.card-name`;
    // On touch-only devices, skip tippy on elements with a click handler (e.g. cards in hand)
    // so that tapping to show the card modal doesn't require a double-tap.
    if (!pointerCanHover && $(linkSelector).closest('[onclick]').length) return;
    tippy(linkSelector, {
        placement: 'auto',
        allowHTML: true,
        appendTo: () => document.body,
        popperOptions: {
            strategy: 'fixed',
            modifiers: [
                {
                    name: 'flip',
                    options: {
                        fallbackPlacements: ['bottom', 'right'],
                    },
                },
                {
                    name: 'preventOverflow',
                    options: {
                        altAxis: true,
                        tether: false,
                    },
                },
            ],
        },
        onTrigger: function (instance, event) {
            event.stopPropagation();
        },
        theme: "cards",
        touch: "hold",
        onShow: function (instance) {
            tippy.hideAll({exclude: instance});
            instance.setContent("Loading...");
            let ref = $(instance.reference);
            let cardId = ref.data('card-id');
            let secured = ref.data('secured') || false ? "secured/" : "";
            if (cardId == null) { //Backwards compatibility in main chat
                cardId = instance.reference.title;
                ref.data('card-id', cardId);
                instance.reference.removeAttribute('title');
            }
            if (profile.imageTooltipPreference) {
                let content = `<img width="350" height="500" src="${BASE_URL}/${secured}images/${cardId}" alt="Loading..."/>`;
                instance.setContent(content);
            } else {
                $.get({
                    dataType: "html",
                    url: `${BASE_URL}/${secured}html/${cardId}`, success: function (data) {
                        let content = `<div class="p-2">${data}</div>`;
                        instance.setContent(content);
                    }
                });
            }
        }
    });
}

function togglePanel(event, tag) {
    event.preventDefault();
    event.stopPropagation();
    $(`[aria-controls='${tag}'] i`).toggleClass("d-none");
    tippy.hideAll({duration: 0});
    if (refresher) clearTimeout(refresher);
    DS.doToggle(game, tag, {callback: processData, errorHandler: errorhandler});
}

function showStatus(data) {
    if (data) {
        $("#gameStatusMessage").html(data);
        bootstrap.Toast.getOrCreateInstance($("#liveToast")).show();
    }
}

function getHistory() {
    let turns = $('#historySelect').val();
    DS.getHistory(game, turns, {callback: loadHistory, errorHandler: errorhandler});
}

function loadHistory(data) {
    let historyDiv = $("#gameHistory");
    historyDiv.empty();
    $.each(data, function (index, content) {
        const dateAndTime = content.timestamp;
        const playerSource = content.source;
        const message = content.message
            .replaceAll("&#64;"+player, "<span style='background-color: #D4D7F9; color:black'>@"+player+"</span>")
            .replaceAll("&#64;All", "<span style='background-color: #D4D7F9; color:black'>@All</span>");
        let timeSpan = $("<span/>").text(dateAndTime).addClass('chat-timestamp');
        let playerLabel = playerSource === "null" ? '' : $("<b/>").text(playerSource);
        let lineElement = $('<p/>').addClass('chat').append(timeSpan, ' ', playerLabel, ' ', message);
        historyDiv.append(lineElement);
    });
    addCardTooltips("#gameHistory");
}

function updateProfileErrorHandler() {
    let result = $('#profileUpdateResult');
    result.text('An error occurred');
    result.stop(true);
    result.css('opacity', 1);
    result.css('color', 'red');
}

function updateProfile() {
    profile.updating = true;
    let email = $('#profileEmail').val();
    let discordID = $('#discordID').val();
    let veknID = $("#veknID").val();
    let country = $("#profileCountry").val();
    DS.updateProfile(email, discordID, veknID, country, {callback: processData, errorHandler: updateProfileErrorHandler});
}

function updatePassword() {
    let profileNewPassword = $('#profileNewPassword').val();
    let profileConfirmPassword = $('#profileConfirmPassword').val();
    if (!profileNewPassword && !profileConfirmPassword) {
        $('#profilePasswordError').text("Enter a new password.");
    } else if (profileNewPassword !== profileConfirmPassword) {
        $('#profilePasswordError').text("Password confirmation does not match.");
    } else {
        DS.changePassword(profileNewPassword, {callback: processData, errorHandler: errorhandler});
        $('#profilePasswordError').text("Password updated.");
    }
}

function renderDesktopViewButton() {
    let viewport = $('meta[name=viewport]').get(0);
    let isDesktop = viewport.content === DESKTOP_VIEWPORT_CONTENT;
    $('#desktopViewLabel').text(isDesktop ? 'Mobile View' : 'Desktop View');
    $('#desktopViewIcon').attr('class', isDesktop ? 'bi bi-phone me-2' : 'bi bi-display me-2');
}

function toggleMobileView(event) {
    if (event) event.preventDefault();
    let viewport = $('meta[name=viewport]').get(0);
    if (viewport.content === DESKTOP_VIEWPORT_CONTENT) {
        viewport.content = 'width=device-width, initial-scale=1, shrink-to-fit=no';
        $('#desktopViewLabel').text('Desktop View');
        $('#desktopViewIcon').attr('class', 'bi bi-display me-2');
    } else {
        viewport.content = DESKTOP_VIEWPORT_CONTENT;
        $('#desktopViewLabel').text('Mobile View');
        $('#desktopViewIcon').attr('class', 'bi bi-phone me-2');
    }
    pointerCanHover = window.matchMedia("(hover: hover)").matches;
    $('body').scrollTop(0);
}

function exportCsv() {
    DS.exportPastGamesAsCsv({callback: (data) => createCsvDownloadLink(data, 'past-games.csv'), errorHandler: errorhandler});
}

function toggleLoading(target) {
    $("#loadingScreen").toggleClass("d-none");
    $(target).toggleClass("d-none");
}

function resetStats() {
    $('#fromDate').val('');
    $('#toDate').val('');
    $('#gameThreshold').val('');
    $('#gameThresholdDeck').val('');
    $('#gameThresholdNation').val('');
    $("#onlyTournaments").prop("checked", false);
    $("#deckNameFilter").val('');
    $("#playerNameFilter").val('');
    $("#nationNameFilter").val('');
    $("#personalNameFilter").val('');
    $("#personalDeckNameFilter").val('');
    $("#personalOpponentNameFilter").val('');
    $("#personalGamesNameFilter").val('');
    $("#gameNameFilter").val('');
    $("#gamePlayerFilter").val('');
    $("#monthFilter").val('');
    renderStats();
}

function renderStatsFor(from, to) {
    $('#fromDate').val(from);
    $('#toDate').val(to);
    renderStats();
}

function renderStats() {
    let treshold = $('#gameThreshold').val();
    let tresholdDeck = $('#gameThresholdDeck').val();
    let gameThresholdNation = $('#gameThresholdNation').val();
    let fromDate = $('#fromDate').val();
    let toDate = $('#toDate').val();
    let isTourney = $("#onlyTournaments").prop("checked");

    if($('#kpiStatsTab').hasClass('active')) {
        toggleLoading("#kpiContainer")
        DS.statsJolKpis(player, {
            callback: (data) => {
                createKpis(data);
                toggleLoading("#kpiContainer");
            },
             errorHandler: (error) => {
                 toggleLoading("#kpiContainer");
                 errorhandler(error);
             }
         });
    } else if ($('#playerStatsTab').hasClass('active')) {
        DS.statsPerPlayer(treshold, fromDate, toDate, isTourney, {
            callback: (data) => {
                createStats(data, "#statsGames tbody");
                filterName('#statsGames tbody tr', 'playerNameFilter', 1);
            },
            errorHandler: (error) => {
                errorhandler(error);
            }
        });
    } else if($('#deckStatsTab').hasClass('active')) {
        DS.statsPerDeck(tresholdDeck, fromDate, toDate, isTourney,{
            callback: (data) => {
                createStats(data, "#statsDeckGames tbody");
                filterName('#statsDeckGames tbody tr', 'deckNameFilter', 1);
            }, errorHandler: errorhandler});
    } else if($('#nationStatsTab').hasClass('active')) {
        DS.statsPerNation(gameThresholdNation, fromDate, toDate, isTourney,{
            callback: (data) => {
                createStats(data, "#statsNationGames tbody");
                filterName('#statsNationGames  tbody tr', 'nationNameFilter', 1);
            }, errorHandler: errorhandler});
    } else if($('#personalStatsTab').hasClass('active')) {
        DS.statsPerOpponent(player, 0, fromDate, toDate, isTourney,{
            callback: (data) => {
                createStatsPersonal(data);
                filterName('#statsPersonalGames tbody tr', 'personalNameFilter', 1);
            }, errorHandler: errorhandler});
        DS.statsPerformanceDeck(player, 0, fromDate, toDate, isTourney,{
            callback: (data) => {
                createStatsPersonalDeck(data);
            }
        });
        DS.statsReactionPlayer(player, 0, fromDate, toDate, isTourney,{
            callback: (data) => {
                createStatsPersonalReaction(data);
            }
        })
    } else if($('#gameStatsTab').hasClass('active')) {
        DS.statsPerGame(0, fromDate, toDate, isTourney,{
            callback: (data) => {
                createStatsGame(data);
                filterName('#statsGameGames tbody tr', 'gameNameFilter', 1);
            }, errorHandler: errorhandler});
    } else if($('#jolMonthlyTab').hasClass('active')) {
        DS.statsJolMonth(0, fromDate, toDate, isTourney, {
            callback: (data) => {
                createStatsJolMonth(data);
                filterName('#statsJolGames tbody tr', 'monthFilter', 1);
            }, errorHandler: errorhandler
        });
        DS.statsJolHour(0, fromDate, toDate, isTourney, {
            callback: (data) => {
                loadJolActionChart(data);
            }, errorHandler: errorhandler
        });
    } else if($('#jolReactionTab').hasClass('active')) {
        DS.statsReactionAvg(0, fromDate, toDate, isTourney, {
            callback: (data) => {
                createStatsJolReaction(data);
                filterName('#statsJolReaction tbody tr', 'playerReactionFilter', 1);
            }, errorHandler: errorhandler
        });
    }else if($('#jolMetricsTab').hasClass('active')) {
        DS.statsMetricsPlayer(0, fromDate, toDate, isTourney,{
            callback: (data) => {
                createMetrics(data, "#playerMetrics tbody");
            }, errorHandler: errorhandler
        });
        DS.statsMetricsGame(0, fromDate, toDate, isTourney,{
            callback: (data) => {
                createMetrics(data, "#gamesMetrics tbody");
            }, errorHandler: errorhandler});
        DS.statsCommandsPlayer(0, fromDate, toDate, isTourney,{
            callback: (data) => {
                createCommands(data, "#playerCommands tbody");
            }, errorHandler: errorhandler});
        DS.statsCommandsGame(0, fromDate, toDate, isTourney,{
            callback: (data) => {
                createCommands(data, "#gameCommands tbody");
            }, errorHandler: errorhandler});
    }
}

function createKpis(kpis) {
    //Active Games Card
    $('#currentMonthActiveGames').text(kpis.activeGames[0]);
    $('#currentMonthActiveGamesChange')
        .empty()
        .append(kpis.activeChangeMonth[0] >=0 ? '<i class="bi bi-arrow-up"></i>' : '<i class="bi bi-arrow-down"></i>')
        .addClass(kpis.activeChangeMonth[0] >=0 ? 'text-success' : 'text-danger')
        .append(kpis.activeChangeMonth[0] + " since last month");
    $('#lastMonthActiveGames').text(kpis.activeGames[1]);
    $('#lastMonthActiveGamesChange')
        .empty()
        .append(kpis.activeChangeMonth[1] >=0 ? '<i class="bi bi-arrow-up"></i>' : '<i class="bi bi-arrow-down"></i>')
        .addClass(kpis.activeChangeMonth[1] >=0 ? 'text-success' : 'text-danger')
        .append(kpis.activeChangeMonth[1] + " since last month");
    $('#beforeLastMonthActiveGames').text(kpis.activeGames[2]);
    $('#beforeLastMonthActiveGamesChange')
        .empty()
        .append(kpis.activeChangeMonth[2] >=0 ? '<i class="bi bi-arrow-up"></i>' : '<i class="bi bi-arrow-down"></i>')
        .addClass(kpis.activeChangeMonth[2] >=0 ? 'text-success' : 'text-danger')
        .append(kpis.activeChangeMonth[2] + " since last month");
    //Tournament Games Card
    $('#currentMonthActiveTournamentGames').text(kpis.tournamentGames[0]);
    $('#currentMonthActiveTournamentGamesChange')
        .empty()
        .append(kpis.activeTourChangeMonth[0] >=0 ? '<i class="bi bi-arrow-up"></i>' : '<i class="bi bi-arrow-down"></i>')
        .addClass(kpis.activeTourChangeMonth[0] >=0 ? 'text-success' : 'text-danger')
        .append(kpis.activeTourChangeMonth[0]+" since last month");
    $('#lastMonthActiveTournamentGames').text(kpis.tournamentGames[1]);
    $('#lastMonthActiveTournamentGamesChange')
        .empty()
        .append(kpis.activeTourChangeMonth[1] >=0 ? '<i class="bi bi-arrow-up"></i>' : '<i class="bi bi-arrow-down"></i>')
        .addClass(kpis.activeTourChangeMonth[1] >=0 ? 'text-success' : 'text-danger')
        .append(kpis.activeTourChangeMonth[1]+" since last month");
    $('#beforeLastMonthActiveTournamentGames').text(kpis.tournamentGames[2]);
    $('#beforeLastMonthActiveTournamentGamesChange')
        .empty()
        .append(kpis.activeTourChangeMonth[2] >=0 ? '<i class="bi bi-arrow-up"></i>' : '<i class="bi bi-arrow-down"></i>')
        .addClass(kpis.activeTourChangeMonth[2] >=0 ? 'text-success' : 'text-danger')
        .append(kpis.activeTourChangeMonth[2] + " since last month");
    //PAST GAMES CARD
    $('#currentMonthPastGames').text(kpis.pastGames);
    $('#currentMonthPastTournamentGames').text(kpis.pastTournament);

    fillTop(kpis.top3PlayersByWins[0], "currentMonthTop");
    fillTop(kpis.top3PlayersByWins[1], "lastMonthTop");
    fillTop(kpis.top3PlayersByWins[2], "beforeLastMonthTop");
    fillTop(kpis.top3DecksByWins[0], "currentMonthTopDecks");
    fillTop(kpis.top3DecksByWins[1], "lastMonthTopDecks");
    fillTop(kpis.top3DecksByWins[2], "beforeLastMonthTopDecks");
    fillTop(kpis.top3NationsByWins[0], "currentMonthTopNations");
    fillTop(kpis.top3NationsByWins[1], "lastMonthTopNations");
    fillTop(kpis.top3NationsByWins[2], "beforeLastMonthTopNations");

    $('#decksKpi').text("ALL DECKS:" + kpis.decks);

    //MOST ACTIVE GAMES
    $('#gamesByPlayerKpi').text(Object.values(kpis.gamesByPlayer)[0]);
    $('#highestActiveLastMonthKpi').text(Object.values(kpis.pastByPlayer)[0]);
    //MOST TOURNAMENT GAMES
    $('#tournamentsByPlayerKpi').text(Object.values(kpis.tournamentsByPlayer)[0]);
    $('#highestTournamentLastMonthKpi').text(Object.values(kpis.pastTournamentByPlayer)[0]);

    $('#oustedByPlayerKpi').text(Object.values(kpis.oustedByPlayer)[0]);
    $('#decksByPlayerKpi').text(Object.values(kpis.decksByPlayer)[0]);

    $('#nationsByPlayerKpi').text("MOST PLAYERS:" + Object.values(kpis.nationsByPlayer)[0]);

    //Activity
    fillMonthlyActivity('currentMonth', kpis.monthlyActivity[0]);
    fillMonthlyActivity('lastMonth', kpis.monthlyActivity[1]);
    fillMonthlyActivity('monthBeforeLast', kpis.monthlyActivity[2]);
    fillOverallOverview(kpis.overallOverviewDto);
    fillPeakActivity(kpis.peakActivityDays, '#peakActivityDays');
    fillPeakActivity(kpis.peakActivityHours, '#peakActivityHours');
    fillPlayerActivity(kpis.playerActivityOverviewDto);
    fillChatCommandRatios(kpis.chatCommandRatioDto);
}

function fillTop(top, target) {
    const topPlayers = document.getElementById(target);
    const isNations = target.toLowerCase().includes("nations");
    topPlayers.innerHTML = top.map((player, index) => {
        const [key, value] = Object.entries(player)[0];
        const display = isNations
            ? `<span class="fi fi-${key.toLowerCase()} me-2"></span>`
            : key;
        return `
        <div class="list-group-item px-0 d-flex justify-content-between align-items-center">
            <div>
                <span class="fw-semibold me-2">${index + 1}.</span>
                ${display}
            </div>

            <span class="text-body-secondary small">
                ${value} wins
            </span>
        </div>
    `;
    }).join("");
}

function fillChatCommandRatios(data) {
    const container = $('#chatCommandRatioPlayers');
    container.empty();

    data.forEach((player, index) => {
        container.append(`
            <div class="list-group-item px-0">
                <div class="d-flex justify-content-between">
                    <span>
                        <span class="fw-semibold me-2">
                            ${index + 1}.
                        </span>
                        ${player.playerName}
                    </span>

                    <span class="fw-semibold">
                        ${Number(player.ratio).toFixed(2)}
                    </span>
                </div>

                <div class="small text-body-secondary">
                    ${Number(player.chat).toLocaleString()} chat
                    &nbsp;·&nbsp;
                    ${Number(player.command).toLocaleString()} commands
                </div>
            </div>
        `);
    });
}
function fillPlayerActivity(data) {
    $('#playerActivityName').text(data.playerName);
    $('#playerTotalActivity').text(data.totalActivity.toLocaleString());
    $('#playerChat').text(data.totalChat.toLocaleString());
    $('#playerCommand').text(data.totalCmd.toLocaleString());
    $('#totalUniqueGames').text(data.totalUniqueGames.toLocaleString());
    $('#averageUniqueGamesPerMonth').text(data.averageUniqueGamesPerMonth.toFixed(2));
    fillPeakActivity(data.mostActiveDaysOfWeek, '#playerActivityDays');
    fillPeakActivity(data.mostActiveHours, '#playerActivityHours');
}

function fillPeakActivity(data, target) {
    const container = $(target);
    container.empty();

    Object.entries(data)
        .sort(([, eventsA], [, eventsB]) => Number(eventsB) - Number(eventsA))
        .forEach(([key, events], index) => {
            const displayTime = target === '#peakActivityHours' || target === '#playerActivityHours' ? `${key}:00` : key;
            container.append(`
                <div class="list-group-item d-flex justify-content-between px-0">
                    <span>
                        <span class="fw-semibold me-2">${index + 1}.</span>
                        ${displayTime}
                    </span>
                    <span class="text-body-secondary">
                        ${Number(events).toLocaleString()} events
                    </span>
                </div>
            `);
        });
}

function fillOverallOverview(data) {
    $('#overallTotalActivity').text(data.totalActivity.toLocaleString());
    $('#overallChat').text(data.totalChat.toLocaleString());
    $('#overallCommand').text(data.totalCmd.toLocaleString());
    $('#overallUniqueUsers').text(data.uniqueUsers.toLocaleString());
    $('#overallMostActivePlayer').text(data.mostActivePlayer);
    $('#overallMostActivePlayerEvents').text(data.mostActivePlayerEvents.toLocaleString());
    $('#overallMostActiveGame').text(data.mostActiveGame);
    $('#overallMostActiveGameEvents').text(data.mostActiveGameEvents[0].toLocaleString());
    $('#overallMostActiveGameChat').text(data.mostActiveGameEvents[1].toLocaleString());
    $('#overallMostActiveGameCommand').text(data.mostActiveGameEvents[2].toLocaleString());
}

function fillMonthlyActivity(prefix, data) {
    $(`#${prefix}Label`).text(data.month);
    $(`#${prefix}TotalActivity`).text(data.totalActivity.toLocaleString());
    $(`#${prefix}Chat`).text(data.totalChat.toLocaleString());
    $(`#${prefix}Command`).text(data.totalCommand.toLocaleString());
    $(`#${prefix}UniqueUsers`).text(data.uniqueUsers.toLocaleString());
    $(`#${prefix}MostActiveDay`).text(data.mostActiveDay);
    $(`#${prefix}MostActiveDayEvents`).text(data.mostActiveDayEvents.toLocaleString());
    $(`#${prefix}MostActiveHour`).text(`${data.mostActiveHour}:00`);
    $(`#${prefix}MostActiveHourEvents`).text(data.mostActiveHourEvents.toLocaleString());

    const topPlayers = $(`#${prefix}TopPlayers`);

    topPlayers.empty();

    Object.entries(data.topPlayers).forEach(([playerName, events], index) => {
        topPlayers.append(`
        <div class="list-group-item d-flex justify-content-between px-0">
            <span>
                <span class="fw-semibold me-2">${index + 1}.</span>
                ${playerName}
            </span>
            <span class="text-body-secondary">
                ${events.toLocaleString()} events
            </span>
        </div>
    `);
    });
}

function createMetrics(data, target) {
    let table = $(target);
    table.empty();
    $.each(data, function (index, count) {
        let row = $("<tr/>");
        row.addClass("border-top")
        let name = $("<td/>").text(index.length > 50 ? index.substring(0, 25) + "..." : index).attr("title", index);
        let activity = $("<td/>").text(count[0]);
        let chat = $("<td/>").text(count[1]);
        let command = $("<td/>").text(count[2]);
        let both = $("<td/>").text(count[3]);
        let ping = $("<td/>").text(count[4]);
        row.append(name, activity, chat, command, both, ping);
        table.append(row);
    })
}

function createCommands(data, target) {
    let commands = $(target);
    commands.empty();
    $.each(data, function (index, count) {
        let row = $("<tr/>");
        row.addClass("border-top")
        let name = $("<td/>").text(index.length > 50 ? index.substring(0, 25) + "..." : index).attr("title", index);
        let timeout = $("<td/>").text(count[0]);
        let vp = $("<td/>").text(count[1]);
        let choose = $("<td/>").text(count[2]);
        let reveal = $("<td/>").text(count[3]);
        let label = $("<td/>").text(count[4]);
        let votes = $("<td/>").text(count[5]);
        let random = $("<td/>").text(count[6]);
        let flip = $("<td/>").text(count[7]);
        let discard = $("<td/>").text(count[8]);
        let draw = $("<td/>").text(count[9]);
        let edge = $("<td/>").text(count[10]);
        let play = $("<td/>").text(count[11]);
        let influence = $("<td/>").text(count[12]);
        let move = $("<td/>").text(count[13]);
        let burn = $("<td/>").text(count[14]);
        let pool = $("<td/>").text(count[15]);
        let blood = $("<td/>").text(count[16]);
        let contest = $("<td/>").text(count[17]);
        let disc = $("<td/>").text(count[18]);
        let capacity = $("<td/>").text(count[19]);
        let unlock = $("<td/>").text(count[20]);
        let lock = $("<td/>").text(count[21]);
        let order = $("<td/>").text(count[22]);
        let show = $("<td/>").text(count[23]);
        let shuffle = $("<td/>").text(count[24]);
        let transfer = $("<td/>").text(count[25]);
        let rfg = $("<td/>").text(count[26]);
        let path = $("<td/>").text(count[27]);
        let sect = $("<td/>").text(count[28]);
        let clan = $("<td/>").text(count[29]);
        let open = $("<td/>").text(count[30]);
        let ping = $("<td/>").text(count[31]);
        let all = $("<td/>").text(count[32]);
        row.append(name, timeout, vp, choose, reveal, label, votes, random, flip, discard, draw, edge, play, influence, move, burn, pool, blood, contest, disc, capacity, unlock, lock, order, show, shuffle, transfer, rfg, path, sect, clan, open, ping, all);
        commands.append(row);
    })
}

function createStats(stats, tableId) {
    let table = $(tableId);
    table.empty();
    $.each(stats, function (index, entry) {
        if(entry != null) {
            let row = $("<tr/>");
            row.addClass("border-top")
            let name = "";
            let playersOfNation = "";
            if(tableId === "#statsNationGames tbody") {
                let flag = entry
                    ? `<span data-tippy-content="${regionNames.of(index)}" class="fi fi-${index.toLowerCase()} fis"></span>`
                    : "";
                name = $("<td/>").text(regionNames.of(index) + " / ").append(flag);
                playersOfNation = $("<td/>").text(entry.playerCount);
            } else {
                name = $("<td/>").text(index);
            }
            let games = $("<td/>").text(entry.allGames);
            let gw = $("<td/>").text(entry.gwCount);
            let vp = $("<td/>").text(entry.vpCount);
            let gwRat = $("<td/>").text(entry.winRate);
            let vpRat = $("<td/>").text(entry.avgVp);
            let highestVp = $("<td/>").text(entry.highestVp);
            let uniqueOpp = $("<td/>").text(entry.uniqueOpponents);
            let mostOpp = $("<td/>").text(entry.mostPlayedOpponent);
            let maxWinStreak = $("<td/>").text(entry.winStreak);
            if(tableId === "#statsGames tbody") {
                row.append(name, games, gw, vp, gwRat, vpRat, highestVp, uniqueOpp, mostOpp, maxWinStreak);
            } else if(tableId === "#statsNationGames tbody") {
                row.append(name, games, gw, vp, gwRat, vpRat, highestVp, maxWinStreak, playersOfNation);
            } else {
                row.append(name, games, gw, vp, gwRat, vpRat, highestVp, maxWinStreak);
            }
            table.append(row);
        }
    })
    if(tableId === "#statsNationGames tbody") {
        createPieChart("nationChartGames", stats, "allGames", "Most Games", true);
        createPieChart("nationChartWins", stats, "gwCount", "Most Wins", true);
        createPieChart("nationChartVp", stats, "vpCount", "Most VP's", true);
        createPieChart("nationChartPlayers", stats, "playerCount", "Most Players", true);
    }
}

function createStatsPersonal(stats) {
    let table = $("#statsPersonalGames tbody");
    table.empty();
    $.each(stats, function (index, entry) {
        let row = $("<tr/>");
        row.addClass("border-top")
        let name = $("<td/>").text(entry.opponent);
        let games = $("<td/>").text(entry.games);
        let wins = $("<td/>").text(entry.wins);
        let winRate = $("<td/>").text(entry.winRate);
        let winRateAgainstOpponent = $("<td/>").text(entry.winRateOpponent);
        let winOpponent = $("<td/>").text(entry.winOpponent);
        let winRateOpponent = $("<td/>").text(entry.oppWinRate);
        let winOther = $("<td/>").text(entry.winOther);
        let losses = $("<td/>").text(entry.losses);
        row.append(name, games, wins, winRate, winRateAgainstOpponent, winOpponent, winRateOpponent, winOther, losses);
        table.append(row);
    })

    loadPersonalChart(stats);
    loadPersonalChart(stats);
}

function createStatsPersonalDeck(stats) {
    let table = $("#statsPersonalDecks tbody");
    table.empty();
    $.each(stats, function (index, entry) {
        let row = $("<tr/>");
        row.addClass("border-top")
        let deckName = $("<td/>").text(entry.deckName);
        let opponentDeckName = $("<td/>").text(entry.opponentDeckName);
        let gameNames = $("<td/>").text(entry.gameNames);
        let games = $("<td/>").text(entry.games);
        let totalWins = $("<td/>").text(entry.totalWins);
        let totalVP = $("<td/>").text(entry.totalVP);
        let averageVP = $("<td/>").text(entry.averageVP);
        let opponentTotalVP = $("<td/>").text(entry.opponentTotalVP);
        let opponentAverageVP = $("<td/>").text(entry.opponentAverageVP);
        let vpDifference = $("<td/>").text(entry.vpDifference);
        row.append(deckName, opponentDeckName, gameNames, games, totalWins, totalVP, averageVP, opponentTotalVP, opponentAverageVP, vpDifference);
        table.append(row);
    })
}

function createStatsPersonalReaction(stats) {
    let table = $("#statsPersonalReaction tbody");
    table.empty();
    $.each(stats, function (index, entry) {
        let row = $("<tr/>");
        row.addClass("border-top")
        let game = $("<td/>").text(entry.gameName);
        let fromPlayer = $("<td/>").text(entry.fromPlayer);
        let command = $("<td/>").text(entry.fromCommand);
        let response = $("<td/>").text(entry.toCommand);
        let reactionTime = $("<td/>").text(entry.reactionTime);
        row.append(game, fromPlayer, command, response, reactionTime);
        table.append(row);
    })
}

function createStatsJolMonth(stats) {
    let table = $("#statsJolGames tbody");
    table.empty();
    $.each(stats, function (index, entry) {
        let row = $("<tr/>");
        row.addClass("border-top")
        let name = $("<td/>").text(index);
        let started = $("<td/>").text(entry.gamesStartedPerMonth);
        let ended = $("<td/>").text(entry.gamesEndedPerMonth);
        let net =  $("<td/>").text(entry.gamesStartedPerMonth - entry.gamesEndedPerMonth);
        let wins = $("<td/>").text(entry.winsPerMonth);
        let winRate = $("<td/>").text(entry.winRate);
        let vps = $("<td/>").text(entry.vpPerMonth);
        let avgVp = $("<td/>").text(entry.avgVp);
        let avgDuration = $("<td/>").text(entry.avgDuration);
        let bestPlayer = $("<td/>").text(entry.bestPlayer);
        let bestDeck = $("<td/>").text(entry.bestDeck);
        let bestNation = "-";
        if (entry.bestNation && entry.bestNation !== "-") {
            let parts = entry.bestNation.match(/^([A-Z]{2})\s*\((\d+)\s*GW\)$/);
            if (parts) {
                let countryCode = parts[1];
                let gw = parts[2];
                let countryName = regionNames.of(countryCode);

                bestNation = $("<td/>")
                    .append($(`<span data-tippy-content="${countryName}"class="fi fi-${countryCode.toLowerCase()} fis"></span>`))
                    .append(" " + countryName + " (" + gw + " GW)");
            }
        } else {
            bestNation = $("<td/>").text("-");
        }
        row.append(name, started, ended, net, wins, winRate, vps, avgVp, avgDuration, bestPlayer, bestDeck, bestNation);
        table.append(row);
    })
    loadJolChart(stats);
}

function createStatsJolReaction(stats) {
    let table = $("#statsJolReaction tbody");
    table.empty();
    $.each(stats, function (index, entry) {
        let row = $("<tr/>");
        row.addClass("border-top")
        let name = $("<td/>").text(index);
        let avg = $("<td/>").text(entry);
        row.append(name, avg);
        table.append(row);
    })
}

function createStatsJolClan(stats) {

    let table = $("#statsJolClans tbody");
    table.empty();
    $.each(stats, function (index, entry) {
        let row = $("<tr/>");
        row.addClass("border-top")
        let name = $("<td/>").text(entry.key);
        let count = $("<td/>").text(entry.value);
        row.append(name, count);
        table.append(row);
    })
}

function createStatsGame(stats) {
    let table = $("#statsGameGames tbody");
    table.empty();
    $.each(stats, function (index, entry) {
        let row = $("<tr/>");
        row.addClass("border-top")
        let gameName = $("<td/>").text(entry.gameName);
        let players = $("<td/>").text(entry.players);
        let duration = $("<td/>").text(entry.duration);
        let isGw = $("<td/>").html(entry.hasGw ? '<i class="bi bi-check-circle text-success"></i>' : '<i class="bi bi-x-circle text-danger"></i>');
        let vps = $("<td/>").text(entry.vps);
        row.append(gameName, players, duration, isGw, vps);
        table.append(row);
    })
}

function toggleMode() {
    const wrapper = $("body");
    const isDark = wrapper.attr("data-bs-theme") !== "dark";
    if (isDark) {
        wrapper.attr("data-bs-theme", "dark");
    } else {
        wrapper.removeAttr("data-bs-theme");
    }
    localStorage.setItem("jol-theme", isDark ? "dark" : "");
}

function shuffleSeeding() {
    const ul = document.getElementById("finalTable");
    const count = ul.children.length;
    const start = Math.floor(Math.random() * count);

    for (let i = 0; i < start; i++) {
        ul.appendChild(ul.firstElementChild);
    }
}

function sortPlayerVekn(round) {
    const ul = document.getElementById("tourPlayer-"+round);

    const items = [...ul.querySelectorAll('li')];

    items.sort((a, b) => {
        return Number(a.dataset.vekn) - Number(b.dataset.vekn);
    });

    ul.append(...items);
}

function sortPlayerNames(round) {
    const ul = document.getElementById("tourPlayer-"+round);

    [...ul.children]
        .sort((a, b) =>
            a.dataset.player.localeCompare(
                b.dataset.player,
                undefined,
                { sensitivity: 'base' }
            )
        )
        .forEach(li => ul.appendChild(li));
}

let sortDirection = {};

function sortTable(columnIndex, id) {
    const table = document.getElementById(id);
    const tbody = table.tBodies[0];
    const rows = Array.from(tbody.rows);

    sortDirection[columnIndex] = !sortDirection[columnIndex];

    rows.sort((a, b) => {
        let x = a.cells[columnIndex]?.innerText.toLowerCase()??"";
        let y = b.cells[columnIndex]?.innerText.toLowerCase()??"";

        // Numeric sorting
        if (!isNaN(x) && !isNaN(y)) {
            x = Number(x);
            y = Number(y);
        }

        return sortDirection[columnIndex]
            ? x > y ? 1 : -1
            : x < y ? 1 : -1;
    });

    rows.forEach(row => tbody.appendChild(row));
}

function sortPercentageTable(columnIndex, id) {
    const table = document.getElementById(id);
    const tbody = table.tBodies[0];
    const rows = Array.from(tbody.rows);

    sortDirection[columnIndex] = !sortDirection[columnIndex];

    rows.sort((a, b) => {
        const aValue = parseFloat(a.cells[columnIndex].innerText.replace("%", ""));
        const bValue = parseFloat(b.cells[columnIndex].innerText.replace("%", ""));

        if (sortDirection[columnIndex]) {
            return aValue - bValue; // ascending
        } else {
            return bValue - aValue; // descending
        }
    });

    rows.forEach(row => tbody.appendChild(row));
}

function filterName(column, id, index) {
    const filter = document.getElementById(id).value.toLowerCase();
    const rows = document.querySelectorAll(column);

    rows.forEach(row => {
        const name = row.querySelector("td:nth-child("+index+")").textContent.toLowerCase();

        if (name.includes(filter)) {
            row.style.display = "";
        } else {
            row.style.display = "none";
        }
    });
}

function durationToSeconds(duration) {
    const match = duration.match(
        /(?:(\d+)d)?\s*(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?/
    );

    if (!match) return 0;

    return Number(match[1] || 0) * 86400
        + Number(match[2] || 0) * 3600
        + Number(match[3] || 0) * 60
        + Number(match[4] || 0);
}

function sortTableByDuration(columnIndex, table) {
    const tbody = document.querySelector(table);

    const rows = Array.from(tbody.querySelectorAll("tr"));

    sortDirection[columnIndex] = !sortDirection[columnIndex];

    rows.sort((a, b) => {
        const durationA = a.cells[columnIndex].textContent.trim();
        const durationB = b.cells[columnIndex].textContent.trim();

        if (sortDirection[columnIndex]) {
            return durationToSeconds(durationA)
                - durationToSeconds(durationB) // ascending
        } else {
            return durationToSeconds(durationB)
                - durationToSeconds(durationA) // descending
        }
    });

    rows.forEach(row => tbody.appendChild(row));
}

function sortTableByBoolean(columnIndex) {
    const tbody = document.querySelector("#statsGameGames tbody");
    const rows = Array.from(tbody.querySelectorAll("tr"));

    sortDirection[columnIndex] = !sortDirection[columnIndex];

    rows.sort((a, b) => {
        const aValue = a.cells[columnIndex]
            .querySelector(".bi-check-circle") !== null;

        const bValue = b.cells[columnIndex]
            .querySelector(".bi-check-circle") !== null;

        return sortDirection[columnIndex]
            ? Number(aValue) - Number(bValue)
            : Number(bValue) - Number(aValue);
    });

    rows.forEach(row => tbody.appendChild(row));
}
