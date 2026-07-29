/**
 * 国际象棋 - AI训练接口模块
 *
 * 提供类 OpenAI Gym 风格接口，方便强化学习算法接入训练。
 *
 * 动作编码:
 *   走法以对象形式 { from: {r,c}, to: {r,c}, promotion?: 'Q|N|R|B' }
 *   或以 UCI 字符串 'e2e4', 'e7e8q' 表示
 *
 * 奖励设计:
 *   - 每步: 0
 *   - 将死对方: +1
 *   - 被将死: -1
 *   - 和棋: 0
 *   - 非法走法: -1（可选模式）
 */
(function (global) {
    'use strict';

    function ChessEnv(fen, aiOptions) {
        this.board = new global.ChessBoard(fen);
        this.ai = new global.ChessAI(aiOptions || {});
        this._illegalPenalty = 0; // 默认不走非法走法
    }

    ChessEnv.create = function (fen, aiOptions) {
        return new ChessEnv(fen, aiOptions);
    };

    /**
     * 重置环境
     * @param {string} [fen] 起始FEN，可选
     */
    ChessEnv.prototype.reset = function (fen) {
        this.board.reset(fen);
        return this.getObservation();
    };

    /**
     * 执行走法
     * @param {object|string} move 走法对象或UCI字符串
     * @returns {{ observation, reward, done, info }}
     */
    ChessEnv.prototype.step = function (move) {
        if (typeof move === 'string') move = this._parseUci(move);
        const event = this.board.move(move);
        if (!event) {
            // 非法走法
            return {
                observation: this.getObservation(),
                reward: -this._illegalPenalty,
                done: false,
                info: { illegal: true },
            };
        }
        const done = event.status === 'checkmate' || event.status === 'stalemate' || event.status === 'fifty-move';
        let reward = 0;
        // 将死时，刚走的一方（opposite of current turn）胜
        if (event.status === 'checkmate') {
            // this.board.turn 是被将死的一方；刚走的是对方
            reward = 1; // 从走子方视角看，自己赢了
        }
        return {
            observation: this.getObservation(),
            reward: reward,
            done: done,
            info: {
                fen: event.fen,
                moveSan: event.moveSan,
                turn: event.turn,
                inCheck: event.inCheck,
                status: event.status,
            },
        };
    };

    /**
     * 获取合法走法列表
     */
    ChessEnv.prototype.getLegalMoves = function () {
        return this.board.generateLegalMoves(this.board.turn);
    };

    /**
     * 获取合法走法的UCI字符串
     */
    ChessEnv.prototype.getLegalUciMoves = function () {
        return this.getLegalMoves().map(m => this._toUci(m));
    };

    /**
     * 让AI走一步
     */
    ChessEnv.prototype.aiMove = function () {
        const r = this.ai.search(this.board);
        if (!r.move) return null;
        const result = this.step(r.move);
        return {
            move: r.move,
            uci: this._toUci(r.move),
            score: r.score,
            nodes: r.nodes,
            pruned: r.pruned,
            elapsedMs: r.elapsedMs,
            stepResult: result,
        };
    };

    /**
     * 获取当前观测
     */
    ChessEnv.prototype.getObservation = function () {
        const b = this.board;
        // 8x8 棋盘表示，每格 0-12 编码（6种棋子*2色 + 空）
        // 白: 1-6 (P=1,N=2,B=3,R=4,Q=5,K=6), 黑: 7-12, 空: 0
        const PIECE_CODE = { P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6 };
        const grid = new Int8Array(64);
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = b.board[r][c];
                if (!p) { grid[r * 8 + c] = 0; continue; }
                const code = PIECE_CODE[p.type];
                grid[r * 8 + c] = p.color === 'w' ? code : code + 6;
            }
        }
        const status = b.getStatus();
        return {
            fen: b.toFEN(),
            grid: grid,
            turn: b.turn,
            legalMoves: status.legalMoves,
            legalUci: status.legalMoves.map(m => this._toUci(m)),
            inCheck: status.inCheck,
            status: status.status,
            castling: b.castling,
            enPassant: b.enPassant,
            halfMove: b.halfMove,
            fullMove: b.fullMove,
            evaluation: b.evaluate(),
        };
    };

    /**
     * 获取所有走法的评估（用于监督学习）
     */
    ChessEnv.prototype.evaluateAllMoves = function () {
        return this.ai.evaluateAllMoves(this.board).map(r => ({
            move: r.move,
            uci: this._toUci(r.move),
            score: r.score,
        }));
    };

    /**
     * 获取底层棋盘实例
     */
    ChessEnv.prototype.getRawBoard = function () {
        return this.board;
    };

    /**
     * 获取AI实例
     */
    ChessEnv.prototype.getAI = function () {
        return this.ai;
    };

    /**
     * 注册事件回调
     */
    ChessEnv.prototype.on = function (event, cb) {
        this.board.on(event, cb);
        return this;
    };

    // ============ 内部工具 ============
    ChessEnv.prototype._toUci = function (m) {
        const from = global.ChessBoard.squareName(m.from.r, m.from.c);
        const to = global.ChessBoard.squareName(m.to.r, m.to.c);
        let uci = from + to;
        if (m.promotion) uci += m.promotion.toLowerCase();
        return uci;
    };

    ChessEnv.prototype._parseUci = function (uci) {
        const from = global.ChessBoard.parseSquare(uci.substring(0, 2));
        const to = global.ChessBoard.parseSquare(uci.substring(2, 4));
        const promotion = uci.length >= 5 ? uci[4].toUpperCase() : null;
        return { from: from, to: to, promotion: promotion };
    };

    global.ChessEnv = ChessEnv;
})(typeof window !== 'undefined' ? window : globalThis);
