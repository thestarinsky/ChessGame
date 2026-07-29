/**
 * 翻棋模式 - AI训练接口模块
 * 提供类 OpenAI Gym 风格接口，方便强化学习算法接入训练。
 *
 * 动作编码:
 *   走法以对象 { from:{r,c}, to:{r,c}, promotion?:'Q|N|R|B' }
 *   或以 UCI 字符串 'e2e4', 'e7e8q' 表示
 *
 * 奖励设计:
 *   - 每步: 0
 *   - 将死对方: +1
 *   - 被将死: -1
 *   - 和棋: 0
 *   - 翻转高价值棋子: 小额奖励(可配置)
 */
(function (global) {
    'use strict';

    function FlipChessEnv(aiOptions) {
        this.board = new global.FlipBoard();
        this.ai = new global.FlipAI(aiOptions || {});
        this._flipReward = 0.001;
    }

    FlipChessEnv.create = function (aiOptions) {
        return new FlipChessEnv(aiOptions);
    };

    /**
     * 重置环境（重新随机分配真实类型）
     */
    FlipChessEnv.prototype.reset = function () {
        this.board.reset();
        return this.getObservation();
    };

    /**
     * 执行走法
     */
    FlipChessEnv.prototype.step = function (move) {
        if (typeof move === 'string') move = this._parseUci(move);
        const event = this.board.move(move);
        if (!event) {
            return {
                observation: this.getObservation(),
                reward: -0.1,
                done: false,
                info: { illegal: true },
            };
        }
        const done = event.status === 'checkmate' || event.status === 'stalemate' || event.status === 'fifty-move';
        let reward = 0;
        if (event.status === 'checkmate') reward = 1;
        if (event.flipped && event.revealedType) {
            reward += this._flipReward * (global.FlipBoard.PIECE_VALUE[event.revealedType] / 100);
        }
        return {
            observation: this.getObservation(),
            reward: reward,
            done: done,
            info: {
                moveSan: event.moveSan,
                turn: event.turn,
                inCheck: event.inCheck,
                status: event.status,
                flipped: event.flipped,
                revealedType: event.revealedType,
            },
        };
    };

    FlipChessEnv.prototype.getLegalMoves = function () {
        return this.board.generateLegalMoves(this.board.turn);
    };

    FlipChessEnv.prototype.getLegalUciMoves = function () {
        return this.getLegalMoves().map(m => this._toUci(m));
    };

    FlipChessEnv.prototype.aiMove = function () {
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

    FlipChessEnv.prototype.getObservation = function () {
        const b = this.board;
        const status = b.getStatus();
        // 网格编码：有效类型 + 翻转状态
        // 白: 1-6, 黑: 7-12, 空: 0, 额外用正负号标记翻转状态
        const PIECE_CODE = { P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6 };
        const grid = new Int8Array(64);
        const flipMask = new Int8Array(64);
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = b.board[r][c];
                if (!p) { grid[r * 8 + c] = 0; continue; }
                const et = global.FlipBoard.effectiveType(p);
                const code = PIECE_CODE[et] || 0;
                grid[r * 8 + c] = p.color === 'w' ? code : code + 6;
                flipMask[r * 8 + c] = p.flipped ? 1 : 0;
            }
        }
        return {
            grid: grid,
            flipMask: flipMask,
            turn: b.turn,
            legalMoves: status.legalMoves,
            legalUci: status.legalMoves.map(m => this._toUci(m)),
            inCheck: status.inCheck,
            status: status.status,
            enPassant: b.enPassant,
            halfMove: b.halfMove,
            fullMove: b.fullMove,
            evaluation: b.evaluate(),
            flippedCount: b.getFlippedCount(),
        };
    };

    FlipChessEnv.prototype.evaluateAllMoves = function () {
        return this.ai.evaluateAllMoves(this.board).map(r => ({
            move: r.move,
            uci: this._toUci(r.move),
            score: r.score,
        }));
    };

    FlipChessEnv.prototype.getRawBoard = function () { return this.board; };
    FlipChessEnv.prototype.getAI = function () { return this.ai; };

    FlipChessEnv.prototype.on = function (event, cb) {
        this.board.on(event, cb);
        return this;
    };

    // ============ 内部工具 ============
    FlipChessEnv.prototype._toUci = function (m) {
        const from = global.FlipBoard.squareName(m.from.r, m.from.c);
        const to = global.FlipBoard.squareName(m.to.r, m.to.c);
        let uci = from + to;
        if (m.promotion) uci += m.promotion.toLowerCase();
        return uci;
    };

    FlipChessEnv.prototype._parseUci = function (uci) {
        const from = global.FlipBoard.parseSquare(uci.substring(0, 2));
        const to = global.FlipBoard.parseSquare(uci.substring(2, 4));
        const promotion = uci.length >= 5 ? uci[4].toUpperCase() : null;
        return { from: from, to: to, promotion: promotion };
    };

    global.FlipChessEnv = FlipChessEnv;
})(typeof window !== 'undefined' ? window : globalThis);
