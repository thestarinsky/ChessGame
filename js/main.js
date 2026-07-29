/**
 * 国际象棋 - UI主模块
 * 负责棋盘渲染、点击交互、AI对战流程、面板更新
 * 支持两种游戏模式: 经典对弈 / 翻棋模式
 */
(function (global) {
    'use strict';

    function oppositeColor(c) { return c === 'w' ? 'b' : 'w'; }

    // ============ 主控制器：游戏模式切换 + 按钮事件统一绑定 ============
    const GameModeController = {
        gameMode: 'classic',
        classicApp: null,
        flipApp: null,
        _bound: false,

        init: function () {
            this.classicApp = Object.create(ChessApp);
            this.flipApp = Object.create(FlipApp);
            this._bindAll();
            this.classicApp.init();
            global.chessApp = this.classicApp;
            console.log('%c国际象棋已加载（经典对弈）', 'color:#00ffcc;font-size:14px');
        },

        getActiveApp: function () {
            return this.gameMode === 'flip' ? this.flipApp : this.classicApp;
        },

        _bindAll: function () {
            if (this._bound) return;
            this._bound = true;
            const self = this;

            // 游戏模式切换
            document.querySelectorAll('.game-mode-btn').forEach(btn => {
                btn.addEventListener('click', function () {
                    const newMode = btn.dataset.gameMode;
                    if (newMode === self.gameMode) return;
                    document.querySelectorAll('.game-mode-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    self.gameMode = newMode;
                    self._applyGameMode();
                });
            });

            // 经典模式子tab
            document.querySelectorAll('#classicTabs .tab-btn').forEach(btn => {
                btn.addEventListener('click', function () {
                    if (self.gameMode !== 'classic') return;
                    document.querySelectorAll('#classicTabs .tab-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    self.classicApp.mode = btn.dataset.mode;
                    self.classicApp._applyMode();
                });
            });

            // 翻棋模式子tab
            document.querySelectorAll('#flipTabs .tab-btn').forEach(btn => {
                btn.addEventListener('click', function () {
                    if (self.gameMode !== 'flip') return;
                    document.querySelectorAll('#flipTabs .tab-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    self.flipApp.mode = btn.dataset.mode;
                    self.flipApp._applyMode();
                });
            });

            // 棋盘点击
            document.getElementById('board').addEventListener('click', function (e) {
                const sq = e.target.closest('.square');
                if (!sq) return;
                const r = parseInt(sq.dataset.r, 10);
                const c = parseInt(sq.dataset.c, 10);
                self.getActiveApp()._onSquareClick(r, c);
            });

            // 通用按钮（委托到活跃app）
            document.getElementById('newGameBtn').addEventListener('click', () => self.getActiveApp().newGame());
            document.getElementById('undoBtn').addEventListener('click', () => self.getActiveApp().undo());
            document.getElementById('aiMoveBtn').addEventListener('click', () => self.getActiveApp().triggerAIMove());
            document.getElementById('flipBtn').addEventListener('click', () => self.getActiveApp().flipBoard());
            document.getElementById('exportBtn').addEventListener('click', () => self.getActiveApp().exportState());
            document.getElementById('overlayBtn').addEventListener('click', () => self.getActiveApp().newGame());
            document.getElementById('aiStepBtn').addEventListener('click', () => self.getActiveApp().aiStep());

            // AI配置
            ['aiDepth', 'useAlphaBeta', 'moveSortHeuristic'].forEach(id => {
                document.getElementById(id).addEventListener('change', () => self.getActiveApp()._applyAIConfig());
            });
            document.getElementById('aiColor').addEventListener('change', function () {
                self.getActiveApp().aiColor = this.value;
                self.getActiveApp()._updatePlayerNames();
                self.getActiveApp()._maybeAITurn();
            });
        },

        _applyGameMode: function () {
            const isFlip = this.gameMode === 'flip';
            document.getElementById('classicTabs').classList.toggle('hidden', isFlip);
            document.getElementById('flipTabs').classList.toggle('hidden', !isFlip);
            document.getElementById('footerHint').innerHTML = isFlip
                ? '翻棋模式：除王和后外，棋子移动后翻转揭示真实类型。控制台可访问 <code>flipChessEnv</code> 进行AI训练。'
                : '详细接口说明请查阅 <code>接口使用说明.md</code>。控制台可访问 <code>chessEnv</code> 进行AI训练。';
            if (isFlip) {
                this.classicApp._detach();
                this.flipApp.init();
                global.chessApp = this.flipApp;
                console.log('%c切换到翻棋模式', 'color:#ffcc00;font-size:14px');
            } else {
                this.flipApp._detach();
                this.classicApp._reattach();
                global.chessApp = this.classicApp;
                console.log('%c切换到经典对弈', 'color:#00ffcc;font-size:14px');
            }
        },
    };

    // ============ 经典对弈 App ============
    const ChessApp = {
        env: null, board: null, ai: null,
        selected: null, legalForSelected: [],
        lastMove: null, flipped: false,
        mode: 'human-vs-ai', aiColor: 'b',
        thinking: false, moveHistory: [],

        init: function () {
            this.env = global.ChessEnv.create(global.ChessBoard.START_FEN, { depth: 3 });
            this.board = this.env.getRawBoard();
            this.ai = this.env.getAI();
            this._bindBoardEvents();
            this.renderBoard();
            this._updatePanels();
            this._updateAIStateView();
            global.chessEnv = this.env;
        },

        _detach: function () {
            this._clearSelection();
            this.thinking = false;
        },

        _reattach: function () {
            this.renderBoard();
            this._updatePanels();
            this._updateAIStateView();
            this._maybeAITurn();
        },

        _bindBoardEvents: function () {
            const self = this;
            this.board.on('move', (e) => { self._onMove(e); });
            this.board.on('gameover', (e) => { self._onGameOver(e); });
            this.board.on('check', (e) => { self._onCheck(e); });
        },

        _applyMode: function () {
            document.getElementById('overlay').classList.add('hidden');
            this.newGame();
            if (this.mode === 'ai-vs-ai') this._aiVsAiLoop();
        },

        _updatePlayerNames: function () {
            const aiLabel = ' (AI)', humanLabel = ' (你)';
            if (this.mode === 'human-vs-human') {
                document.getElementById('topPlayerName').textContent = '黑方';
                document.getElementById('bottomPlayerName').textContent = '白方';
            } else if (this.mode === 'ai-vs-ai') {
                document.getElementById('topPlayerName').textContent = '黑方 (AI)';
                document.getElementById('bottomPlayerName').textContent = '白方 (AI)';
            } else {
                if (this.aiColor === 'b') {
                    document.getElementById('topPlayerName').textContent = '黑方' + aiLabel;
                    document.getElementById('bottomPlayerName').textContent = '白方' + humanLabel;
                } else {
                    document.getElementById('topPlayerName').textContent = '黑方' + humanLabel;
                    document.getElementById('bottomPlayerName').textContent = '白方' + aiLabel;
                }
            }
        },

        newGame: function () {
            this.env.reset(global.ChessBoard.START_FEN);
            this.selected = null;
            this.legalForSelected = [];
            this.lastMove = null;
            this.moveHistory = [];
            this.thinking = false;
            document.getElementById('overlay').classList.add('hidden');
            this._updatePlayerNames();
            this.renderBoard();
            this._updatePanels();
            this._maybeAITurn();
        },

        undo: function () {
            if (this.mode === 'human-vs-ai' && this.moveHistory.length >= 2) {
                this.board.undo(); this.board.undo();
            } else if (this.moveHistory.length >= 1) {
                this.board.undo();
            }
            this.moveHistory.pop();
            if (this.mode === 'human-vs-ai') this.moveHistory.pop();
            this.selected = null;
            this.legalForSelected = [];
            this.lastMove = this.moveHistory[this.moveHistory.length - 1] || null;
            this.renderBoard();
            this._updatePanels();
        },

        flipBoard: function () { this.flipped = !this.flipped; this.renderBoard(); },

        exportState: function () { prompt('当前FEN:', this.board.toFEN()); },

        _onSquareClick: function (r, c) {
            if (this.thinking) return;
            if (this.mode === 'ai-vs-ai' || this.mode === 'training') return;
            if (this.mode === 'human-vs-ai' && this.board.turn === this.aiColor) return;
            const piece = this.board.get(r, c);
            if (this.selected) {
                const move = this.legalForSelected.find(m => m.to.r === r && m.to.c === c);
                if (move) { this._playMove(move); return; }
                if (piece && piece.color === this.board.turn) this._select(r, c);
                else this._clearSelection();
            } else {
                if (piece && piece.color === this.board.turn) this._select(r, c);
            }
        },

        _select: function (r, c) {
            this.selected = { r, c };
            const all = this.board.generateLegalMoves(this.board.turn);
            this.legalForSelected = all.filter(m => m.from.r === r && m.from.c === c);
            this.renderBoard();
        },

        _clearSelection: function () {
            this.selected = null;
            this.legalForSelected = [];
            this.renderBoard();
        },

        _playMove: function (move) {
            if (move.piece && move.piece.type === 'P') {
                const promoRank = move.piece.color === 'w' ? 0 : 7;
                if (move.to.r === promoRank) {
                    const choice = prompt('选择升变 (Q/R/B/N):', 'Q') || 'Q';
                    const final = this.legalForSelected.find(m =>
                        m.to.r === move.to.r && m.to.c === move.to.c && m.promotion === choice.toUpperCase()
                    );
                    if (final) move = final;
                }
            }
            const result = this.env.step(move);
            this._clearSelection();
            this._afterMove(result);
            if (!result.done) this._maybeAITurn();
        },

        triggerAIMove: function () {
            if (this.thinking) return;
            this._doAIMove();
            this._maybeAITurn();
        },

        _maybeAITurn: function () {
            if (this.mode === 'human-vs-ai' && this.board.turn === this.aiColor && !this._isGameOver()) {
                setTimeout(() => this._doAIMove(), +document.getElementById('aiThinkDelay').value);
            } else if (this.mode === 'ai-vs-ai' && !this._isGameOver()) {
                setTimeout(() => this._doAIMove(), +document.getElementById('aiThinkDelay').value);
            }
        },

        _aiVsAiLoop: function () { this._maybeAITurn(); },

        _doAIMove: function () {
            if (this._isGameOver()) return;
            this.thinking = true;
            const turn = this.board.turn;
            document.getElementById(turn === 'w' ? 'bottomThink' : 'topThink').textContent = '思考中...';
            setTimeout(() => {
                const r = this.ai.search(this.board);
                document.getElementById(turn === 'w' ? 'bottomThink' : 'topThink').textContent =
                    r.elapsedMs.toFixed(0) + 'ms / ' + r.nodes + '节点';
                let result = { done: false };
                if (r.move) {
                    result = this.env.step(r.move);
                    this._afterMove(result);
                }
                this.thinking = false;
                if (!result.done) this._maybeAITurn();
            }, 0);
        },

        _afterMove: function (result) {
            const last = this.board.history[this.board.history.length - 1];
            if (last) {
                this.lastMove = last.move;
                this.moveHistory.push(last.move);
            }
            this.renderBoard();
            this._updatePanels();
            this._updateMoveList();
            this._updateAIStateView();
        },

        _onMove: function (e) {},
        _onGameOver: function (e) {
            let title, text;
            if (e.status === 'checkmate') {
                const winner = e.turn === 'w' ? '黑方' : '白方';
                title = '将杀！'; text = winner + '获胜！';
            } else if (e.status === 'stalemate') { title = '逼和'; text = '没有合法走法，和棋。'; }
            else if (e.status === 'fifty-move') { title = '和棋'; text = '50步规则。'; }
            document.getElementById('overlayTitle').textContent = title;
            document.getElementById('overlayText').textContent = text;
            document.getElementById('overlayBtn').textContent = '新游戏';
            document.getElementById('overlay').classList.remove('hidden');
        },
        _onCheck: function (e) {},

        _isGameOver: function () {
            const s = this.board.getStatus().status;
            return s === 'checkmate' || s === 'stalemate' || s === 'fifty-move';
        },

        _applyAIConfig: function () {
            this.ai.depth = +document.getElementById('aiDepth').value;
            this.ai.useAlphaBeta = document.getElementById('useAlphaBeta').checked;
            this.ai.moveSortHeuristic = document.getElementById('moveSortHeuristic').checked;
        },

        aiStep: function () {
            const r = this.env.aiMove();
            if (r) {
                this.lastMove = r.move;
                this.moveHistory.push(r.move);
                this.renderBoard();
                this._updatePanels();
                this._updateMoveList();
                this._updateAIStateView();
            }
            return r;
        },

        renderBoard: function () {
            const boardEl = document.getElementById('board');
            boardEl.innerHTML = '';
            const rows = this.flipped ? [...Array(8).keys()].reverse() : [...Array(8).keys()];
            const cols = this.flipped ? [...Array(8).keys()].reverse() : [...Array(8).keys()];
            const checkSq = this.board.isInCheck(this.board.turn) ? this.board.findKing(this.board.turn) : null;
            for (const r of rows) {
                for (const c of cols) {
                    const sq = document.createElement('div');
                    sq.className = 'square ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
                    sq.dataset.r = r; sq.dataset.c = c;
                    if (this.selected && this.selected.r === r && this.selected.c === c) sq.classList.add('selected');
                    const legalMove = this.legalForSelected.find(m => m.to.r === r && m.to.c === c);
                    if (legalMove) sq.classList.add(legalMove.captured || legalMove.enPassant ? 'legal-capture' : 'legal-move');
                    if (this.lastMove && ((this.lastMove.from.r === r && this.lastMove.from.c === c) ||
                        (this.lastMove.to.r === r && this.lastMove.to.c === c))) sq.classList.add('last-move');
                    if (checkSq && checkSq.r === r && checkSq.c === c) sq.classList.add('in-check');
                    if ((this.flipped ? c === 7 : c === 0)) {
                        const rk = document.createElement('span');
                        rk.className = 'coord rank';
                        rk.textContent = (8 - r);
                        sq.appendChild(rk);
                    }
                    if ((this.flipped ? r === 0 : r === 7)) {
                        const fl = document.createElement('span');
                        fl.className = 'coord file';
                        fl.textContent = global.ChessBoard.FILES[c];
                        sq.appendChild(fl);
                    }
                    const p = this.board.get(r, c);
                    if (p) {
                        const piece = document.createElement('span');
                        piece.className = 'piece ' + p.color;
                        piece.textContent = global.ChessBoard.PIECE_SYMBOL[p.color][p.type];
                        sq.appendChild(piece);
                    }
                    boardEl.appendChild(sq);
                }
            }
        },

        _updatePanels: function () {
            const status = this.board.getStatus();
            document.getElementById('turnInfo').textContent = this.board.turn === 'w' ? '白方' : '黑方';
            const statusText = {
                ongoing: this.board.isInCheck(this.board.turn) ? '将军!' : '进行中',
                checkmate: '将杀', stalemate: '逼和', 'fifty-move': '50步和棋',
            };
            document.getElementById('statusInfo').textContent = statusText[status.status] || status.status;
            document.getElementById('moveCount').textContent = this.board.history.length;
            document.getElementById('evalScore').textContent = (this.board.evaluate() / 100).toFixed(2);
            const captured = { w: [], b: [] };
            const initial = { P: 8, N: 2, B: 2, R: 2, Q: 1, K: 1 };
            const current = { w: { P: 0, N: 0, B: 0, R: 0, Q: 0, K: 0 }, b: { P: 0, N: 0, B: 0, R: 0, Q: 0, K: 0 } };
            for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
                const p = this.board.board[r][c];
                if (p) current[p.color][p.type]++;
            }
            ['w', 'b'].forEach(color => {
                ['P', 'N', 'B', 'R', 'Q'].forEach(type => {
                    const missing = initial[type] - current[color][type];
                    for (let i = 0; i < missing; i++) captured[oppositeColor(color)].push(type);
                });
            });
            document.getElementById('topCaptured').textContent =
                captured.w.map(t => global.ChessBoard.PIECE_SYMBOL.b[t]).join(' ');
            document.getElementById('bottomCaptured').textContent =
                captured.b.map(t => global.ChessBoard.PIECE_SYMBOL.w[t]).join(' ');
        },

        _updateMoveList: function () {
            const list = document.getElementById('moveList');
            let html = '';
            for (let i = 0; i < this.moveHistory.length; i += 2) {
                const num = Math.floor(i / 2) + 1;
                const w = this.moveHistory[i] ? this.board.moveToSan(this.moveHistory[i]) : '';
                const b = this.moveHistory[i + 1] ? this.board.moveToSan(this.moveHistory[i + 1]) : '';
                html += `<span class="move-num">${num}.</span><span class="move-w">${w}</span>`;
                if (b) html += `<span class="move-b">${b}</span>`;
                html += '<br>';
            }
            list.innerHTML = html;
            list.scrollTop = list.scrollHeight;
        },

        _updateAIStateView: function () {
            const obs = this.env.getObservation();
            const lines = [
                'FEN: ' + obs.fen,
                '回合: ' + (obs.turn === 'w' ? '白' : '黑'),
                '状态: ' + obs.status,
                '将军: ' + (obs.inCheck ? '是' : '否'),
                '评估: ' + (obs.evaluation / 100).toFixed(2),
                '合法走法: ' + obs.legalMoves.length,
                '易位权: ' + obs.castling,
                '过路兵: ' + (obs.enPassant ? global.ChessBoard.squareName(obs.enPassant.r, obs.enPassant.c) : '-'),
                '半步: ' + obs.halfMove + ' 全步: ' + obs.fullMove,
                '', 'AI统计:',
                '  深度: ' + this.ai.depth,
                '  节点: ' + this.ai.nodes,
                '  剪枝: ' + this.ai.pruned,
                '  耗时: ' + this.ai.elapsedMs.toFixed(0) + 'ms',
            ];
            document.getElementById('aiStateView').textContent = lines.join('\n');
        },
    };

    // ============ 翻棋模式 App ============
    const FlipApp = {
        env: null, board: null, ai: null,
        selected: null, legalForSelected: [],
        lastMove: null, lastFlipped: null, flipped: false,
        mode: 'human-vs-ai', aiColor: 'b',
        thinking: false, moveHistory: [],

        init: function () {
            this.env = global.FlipChessEnv.create({ depth: 3 });
            this.board = this.env.getRawBoard();
            this.ai = this.env.getAI();
            this.selected = null;
            this.legalForSelected = [];
            this.lastMove = null;
            this.lastFlipped = null;
            this.moveHistory = [];
            this.thinking = false;
            this.mode = 'human-vs-ai';
            this.aiColor = 'b';
            this._bindBoardEvents();
            this.renderBoard();
            this._updatePanels();
            this._updateAIStateView();
            global.flipChessEnv = this.env;
        },

        _detach: function () {
            this._clearSelection();
            this.thinking = false;
        },

        _bindBoardEvents: function () {
            const self = this;
            this.board.on('move', (e) => { self._onMove(e); });
            this.board.on('gameover', (e) => { self._onGameOver(e); });
            this.board.on('check', (e) => { self._onCheck(e); });
        },

        _applyMode: function () {
            document.getElementById('overlay').classList.add('hidden');
            this.newGame();
            if (this.mode === 'ai-vs-ai') this._aiVsAiLoop();
        },

        _updatePlayerNames: function () {
            const aiLabel = ' (AI)', humanLabel = ' (你)';
            if (this.mode === 'human-vs-human') {
                document.getElementById('topPlayerName').textContent = '黑方';
                document.getElementById('bottomPlayerName').textContent = '白方';
            } else if (this.mode === 'ai-vs-ai') {
                document.getElementById('topPlayerName').textContent = '黑方 (AI)';
                document.getElementById('bottomPlayerName').textContent = '白方 (AI)';
            } else {
                if (this.aiColor === 'b') {
                    document.getElementById('topPlayerName').textContent = '黑方' + aiLabel;
                    document.getElementById('bottomPlayerName').textContent = '白方' + humanLabel;
                } else {
                    document.getElementById('topPlayerName').textContent = '黑方' + humanLabel;
                    document.getElementById('bottomPlayerName').textContent = '白方' + aiLabel;
                }
            }
        },

        newGame: function () {
            this.env.reset();
            this.selected = null;
            this.legalForSelected = [];
            this.lastMove = null;
            this.lastFlipped = null;
            this.moveHistory = [];
            this.thinking = false;
            document.getElementById('overlay').classList.add('hidden');
            this._updatePlayerNames();
            this.renderBoard();
            this._updatePanels();
            this._maybeAITurn();
        },

        undo: function () {
            if (this.mode === 'human-vs-ai' && this.moveHistory.length >= 2) {
                this.board.undo(); this.board.undo();
            } else if (this.moveHistory.length >= 1) {
                this.board.undo();
            }
            this.moveHistory.pop();
            if (this.mode === 'human-vs-ai') this.moveHistory.pop();
            this.selected = null;
            this.legalForSelected = [];
            this.lastMove = this.moveHistory[this.moveHistory.length - 1] || null;
            this.lastFlipped = null;
            this.renderBoard();
            this._updatePanels();
        },

        flipBoard: function () { this.flipped = !this.flipped; this.renderBoard(); },

        exportState: function () {
            const json = JSON.stringify(this.board.toJSON());
            prompt('当前翻棋状态(JSON):', json);
        },

        _onSquareClick: function (r, c) {
            if (this.thinking) return;
            if (this.mode === 'ai-vs-ai' || this.mode === 'training') return;
            if (this.mode === 'human-vs-ai' && this.board.turn === this.aiColor) return;
            const piece = this.board.get(r, c);
            if (this.selected) {
                const move = this.legalForSelected.find(m => m.to.r === r && m.to.c === c);
                if (move) { this._playMove(move); return; }
                if (piece && piece.color === this.board.turn) this._select(r, c);
                else this._clearSelection();
            } else {
                if (piece && piece.color === this.board.turn) this._select(r, c);
            }
        },

        _select: function (r, c) {
            this.selected = { r, c };
            const all = this.board.generateLegalMoves(this.board.turn);
            this.legalForSelected = all.filter(m => m.from.r === r && m.from.c === c);
            this.renderBoard();
        },

        _clearSelection: function () {
            this.selected = null;
            this.legalForSelected = [];
            this.renderBoard();
        },

        _playMove: function (move) {
            const effType = global.FlipBoard.effectiveType(move.piece);
            if (effType === 'P') {
                const promoRank = move.piece.color === 'w' ? 0 : 7;
                if (move.to.r === promoRank) {
                    const choice = prompt('选择升变 (Q/R/B/N):', 'Q') || 'Q';
                    const final = this.legalForSelected.find(m =>
                        m.to.r === move.to.r && m.to.c === move.to.c && m.promotion === choice.toUpperCase()
                    );
                    if (final) move = final;
                }
            }
            const result = this.env.step(move);
            this._clearSelection();
            this._afterMove(result);
            if (!result.done) this._maybeAITurn();
        },

        triggerAIMove: function () {
            if (this.thinking) return;
            this._doAIMove();
            this._maybeAITurn();
        },

        _maybeAITurn: function () {
            if (this.mode === 'human-vs-ai' && this.board.turn === this.aiColor && !this._isGameOver()) {
                setTimeout(() => this._doAIMove(), +document.getElementById('aiThinkDelay').value);
            } else if (this.mode === 'ai-vs-ai' && !this._isGameOver()) {
                setTimeout(() => this._doAIMove(), +document.getElementById('aiThinkDelay').value);
            }
        },

        _aiVsAiLoop: function () { this._maybeAITurn(); },

        _doAIMove: function () {
            if (this._isGameOver()) return;
            this.thinking = true;
            const turn = this.board.turn;
            document.getElementById(turn === 'w' ? 'bottomThink' : 'topThink').textContent = '思考中...';
            setTimeout(() => {
                const r = this.ai.search(this.board);
                document.getElementById(turn === 'w' ? 'bottomThink' : 'topThink').textContent =
                    r.elapsedMs.toFixed(0) + 'ms / ' + r.nodes + '节点';
                let result = { done: false };
                if (r.move) {
                    result = this.env.step(r.move);
                    this._afterMove(result);
                }
                this.thinking = false;
                if (!result.done) this._maybeAITurn();
            }, 0);
        },

        _afterMove: function (result) {
            const last = this.board.history[this.board.history.length - 1];
            if (last) {
                this.lastMove = last.move;
                this.moveHistory.push(last.move);
                if (last.move.flipped) {
                    this.lastFlipped = { r: last.move.to.r, c: last.move.to.c, type: last.move.piece.trueType };
                } else {
                    this.lastFlipped = null;
                }
            }
            this.renderBoard();
            this._updatePanels();
            this._updateMoveList();
            this._updateAIStateView();
        },

        _onMove: function (e) {
            if (e.flipped) {
                console.log('%c棋子翻转！真实类型: ' + e.revealedType, 'color:#ffcc00;font-weight:bold');
            }
        },

        _onGameOver: function (e) {
            let title, text;
            if (e.status === 'checkmate') {
                const winner = e.turn === 'w' ? '黑方' : '白方';
                title = '将杀！'; text = winner + '获胜！';
            } else if (e.status === 'stalemate') { title = '逼和'; text = '没有合法走法，和棋。'; }
            else if (e.status === 'fifty-move') { title = '和棋'; text = '50步规则。'; }
            document.getElementById('overlayTitle').textContent = title;
            document.getElementById('overlayText').textContent = text;
            document.getElementById('overlayBtn').textContent = '新游戏';
            document.getElementById('overlay').classList.remove('hidden');
        },

        _onCheck: function (e) {},

        _isGameOver: function () {
            const s = this.board.getStatus().status;
            return s === 'checkmate' || s === 'stalemate' || s === 'fifty-move';
        },

        _applyAIConfig: function () {
            this.ai.depth = +document.getElementById('aiDepth').value;
            this.ai.useAlphaBeta = document.getElementById('useAlphaBeta').checked;
            this.ai.moveSortHeuristic = document.getElementById('moveSortHeuristic').checked;
        },

        aiStep: function () {
            const r = this.env.aiMove();
            if (r) {
                this.lastMove = r.move;
                this.moveHistory.push(r.move);
                if (r.move.flipped) {
                    this.lastFlipped = { r: r.move.to.r, c: r.move.to.c, type: r.move.piece.trueType };
                }
                this.renderBoard();
                this._updatePanels();
                this._updateMoveList();
                this._updateAIStateView();
            }
            return r;
        },

        renderBoard: function () {
            const boardEl = document.getElementById('board');
            boardEl.innerHTML = '';
            const rows = this.flipped ? [...Array(8).keys()].reverse() : [...Array(8).keys()];
            const cols = this.flipped ? [...Array(8).keys()].reverse() : [...Array(8).keys()];
            const checkSq = this.board.isInCheck(this.board.turn) ? this.board.findKing(this.board.turn) : null;
            for (const r of rows) {
                for (const c of cols) {
                    const sq = document.createElement('div');
                    sq.className = 'square ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
                    sq.dataset.r = r; sq.dataset.c = c;
                    if (this.selected && this.selected.r === r && this.selected.c === c) sq.classList.add('selected');
                    const legalMove = this.legalForSelected.find(m => m.to.r === r && m.to.c === c);
                    if (legalMove) sq.classList.add(legalMove.captured || legalMove.enPassant ? 'legal-capture' : 'legal-move');
                    if (this.lastMove && ((this.lastMove.from.r === r && this.lastMove.from.c === c) ||
                        (this.lastMove.to.r === r && this.lastMove.to.c === c))) sq.classList.add('last-move');
                    if (checkSq && checkSq.r === r && checkSq.c === c) sq.classList.add('in-check');
                    if ((this.flipped ? c === 7 : c === 0)) {
                        const rk = document.createElement('span');
                        rk.className = 'coord rank';
                        rk.textContent = (8 - r);
                        sq.appendChild(rk);
                    }
                    if ((this.flipped ? r === 0 : r === 7)) {
                        const fl = document.createElement('span');
                        fl.className = 'coord file';
                        fl.textContent = global.FlipBoard.FILES[c];
                        sq.appendChild(fl);
                    }
                    const p = this.board.get(r, c);
                    if (p) {
                        const piece = document.createElement('span');
                        if (p.type === 'K' || p.type === 'Q' || p.flipped) {
                            const displayType = p.type === 'K' || p.type === 'Q' ? p.type : p.trueType;
                            piece.className = 'piece ' + p.color;
                            if (this.lastFlipped && this.lastFlipped.r === r && this.lastFlipped.c === c) {
                                piece.classList.add('just-flipped');
                            }
                            piece.textContent = global.FlipBoard.PIECE_SYMBOL[p.color][displayType];
                        } else {
                            piece.className = 'piece face-down ' + p.color;
                            piece.textContent = '?';
                        }
                        sq.appendChild(piece);
                    }
                    boardEl.appendChild(sq);
                }
            }
        },

        _updatePanels: function () {
            const status = this.board.getStatus();
            document.getElementById('turnInfo').textContent = this.board.turn === 'w' ? '白方' : '黑方';
            const statusText = {
                ongoing: this.board.isInCheck(this.board.turn) ? '将军!' : '进行中',
                checkmate: '将杀', stalemate: '逼和', 'fifty-move': '50步和棋',
            };
            document.getElementById('statusInfo').textContent = statusText[status.status] || status.status;
            document.getElementById('moveCount').textContent = this.board.history.length;
            document.getElementById('evalScore').textContent = (this.board.evaluate() / 100).toFixed(2);
            const captured = { w: [], b: [] };
            const initial = { P: 8, N: 2, B: 2, R: 2, Q: 1, K: 1 };
            const current = { w: { P: 0, N: 0, B: 0, R: 0, Q: 0, K: 0 }, b: { P: 0, N: 0, B: 0, R: 0, Q: 0, K: 0 } };
            for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
                const p = this.board.board[r][c];
                if (p) {
                    const et = global.FlipBoard.effectiveType(p);
                    current[p.color][et]++;
                }
            }
            ['w', 'b'].forEach(color => {
                ['P', 'N', 'B', 'R', 'Q'].forEach(type => {
                    const missing = initial[type] - current[color][type];
                    for (let i = 0; i < missing; i++) captured[oppositeColor(color)].push(type);
                });
            });
            document.getElementById('topCaptured').textContent =
                captured.w.map(t => global.FlipBoard.PIECE_SYMBOL.b[t]).join(' ');
            document.getElementById('bottomCaptured').textContent =
                captured.b.map(t => global.FlipBoard.PIECE_SYMBOL.w[t]).join(' ');
        },

        _updateMoveList: function () {
            const list = document.getElementById('moveList');
            let html = '';
            for (let i = 0; i < this.moveHistory.length; i += 2) {
                const num = Math.floor(i / 2) + 1;
                const w = this.moveHistory[i] ? this.board.moveToSan(this.moveHistory[i]) : '';
                const b = this.moveHistory[i + 1] ? this.board.moveToSan(this.moveHistory[i + 1]) : '';
                html += `<span class="move-num">${num}.</span><span class="move-w">${w}</span>`;
                if (b) html += `<span class="move-b">${b}</span>`;
                html += '<br>';
            }
            list.innerHTML = html;
            list.scrollTop = list.scrollHeight;
        },

        _updateAIStateView: function () {
            const obs = this.env.getObservation();
            const flipCount = this.board.getFlippedCount();
            const lines = [
                '模式: 翻棋',
                '回合: ' + (obs.turn === 'w' ? '白' : '黑'),
                '状态: ' + obs.status,
                '将军: ' + (obs.inCheck ? '是' : '否'),
                '评估: ' + (obs.evaluation / 100).toFixed(2),
                '合法走法: ' + obs.legalMoves.length,
                '过路兵: ' + (obs.enPassant ? global.FlipBoard.squareName(obs.enPassant.r, obs.enPassant.c) : '-'),
                '半步: ' + obs.halfMove + ' 全步: ' + obs.fullMove,
                '已翻转: ' + flipCount.flipped + '/' + flipCount.total,
                '', 'AI统计:',
                '  深度: ' + this.ai.depth,
                '  节点: ' + this.ai.nodes,
                '  剪枝: ' + this.ai.pruned,
                '  耗时: ' + this.ai.elapsedMs.toFixed(0) + 'ms',
            ];
            document.getElementById('aiStateView').textContent = lines.join('\n');
        },
    };

    global.ChessApp = ChessApp;
    global.FlipApp = FlipApp;
    global.GameModeController = GameModeController;
    document.addEventListener('DOMContentLoaded', function () { GameModeController.init(); });
})(typeof window !== 'undefined' ? window : globalThis);
