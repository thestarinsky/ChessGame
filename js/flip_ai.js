/**
 * 翻棋模式 - AI引擎
 * 实现 Minimax + Alpha-Beta 剪枝算法
 *
 * 特性:
 *   - 深度可配置搜索
 *   - Alpha-Beta 剪枝
 *   - 走法排序启发（MVV-LVA + 翻转优先级）
 *   - 静态局面评估（有效子力 + 翻转策略）
 *   - 性能统计
 *
 * 注意: AI在搜索时可以看到所有棋子的真实类型(全知视角)，
 *       这是对不完全信息游戏的简化处理。
 *       评估函数会考虑翻转带来的信息价值。
 */
(function (global) {
    'use strict';

    const INF = 1000000;
    const PIECE_VALUE = global.FlipBoard.PIECE_VALUE;

    function FlipAI(options) {
        options = options || {};
        this.depth = options.depth || 3;
        this.useAlphaBeta = options.useAlphaBeta !== false;
        this.moveSortHeuristic = options.moveSortHeuristic !== false;
        this.nodes = 0;
        this.pruned = 0;
        this.elapsedMs = 0;
        this.bestMove = null;
        this.bestScore = 0;
    }

    // 走法排序：优先吃子、升变、翻转高价值棋子
    FlipAI.prototype._orderMoves = function (moves) {
        if (!this.moveSortHeuristic) return moves;
        return moves.map(m => {
            let score = 0;
            if (m.captured) {
                const capType = global.FlipBoard.effectiveType(m.captured);
                const moverType = global.FlipBoard.effectiveType(m.piece);
                score += 10 * (PIECE_VALUE[capType] || 0) - (PIECE_VALUE[moverType] || 0);
            }
            if (m.promotion) score += 800;
            // 翻转奖励：翻开高价值棋子有信息价值
            if (m.flipped) {
                const trueVal = m.piece.trueType ? PIECE_VALUE[m.piece.trueType] : 0;
                score += trueVal * 0.1;
            }
            return { move: m, score: score };
        }).sort((a, b) => b.score - a.score).map(x => x.move);
    };

    /**
     * 搜索最佳走法
     */
    FlipAI.prototype.search = function (board, depth) {
        depth = depth || this.depth;
        this.nodes = 0;
        this.pruned = 0;
        this.bestMove = null;
        this.bestScore = 0;
        const start = (typeof performance !== 'undefined') ? performance.now() : Date.now();

        const moves = this._orderMoves(board.generateLegalMoves(board.turn));
        let bestMove = null;
        let bestScore = -INF;
        const color = board.turn === 'w' ? 1 : -1;
        let alpha = -INF, beta = INF;

        for (const m of moves) {
            const undo = board._makeMove(m);
            const score = -this._negamax(board, depth - 1, -beta, -alpha);
            board._unmakeMove(undo);
            if (score > bestScore) {
                bestScore = score;
                bestMove = m;
            }
            if (score > alpha) alpha = score;
        }

        this.bestMove = bestMove;
        this.bestScore = bestScore * color;
        this.elapsedMs = ((typeof performance !== 'undefined') ? performance.now() : Date.now()) - start;
        return {
            move: bestMove,
            score: this.bestScore,
            nodes: this.nodes,
            pruned: this.pruned,
            elapsedMs: this.elapsedMs,
        };
    };

    FlipAI.prototype._negamax = function (board, depth, alpha, beta) {
        this.nodes++;
        const status = board.getStatus();
        if (status.status === 'checkmate') {
            return -INF + (this.depth - depth);
        }
        if (status.status === 'stalemate' || status.status === 'fifty-move') {
            return 0;
        }
        if (depth === 0) {
            const eval_ = board.evaluate();
            return board.turn === 'w' ? eval_ : -eval_;
        }

        const moves = this._orderMoves(status.legalMoves);
        if (this.useAlphaBeta) {
            let value = -INF;
            for (const m of moves) {
                const undo = board._makeMove(m);
                const score = -this._negamax(board, depth - 1, -beta, -alpha);
                board._unmakeMove(undo);
                if (score > value) value = score;
                if (value > alpha) alpha = value;
                if (alpha >= beta) { this.pruned++; break; }
            }
            return value;
        } else {
            let value = -INF;
            for (const m of moves) {
                const undo = board._makeMove(m);
                const score = -this._negamax(board, depth - 1, -INF, INF);
                board._unmakeMove(undo);
                if (score > value) value = score;
            }
            return value;
        }
    };

    /**
     * 评估所有走法（用于训练数据收集）
     */
    FlipAI.prototype.evaluateAllMoves = function (board, depth) {
        depth = depth || Math.max(1, this.depth - 1);
        const moves = this._orderMoves(board.generateLegalMoves(board.turn));
        const color = board.turn === 'w' ? 1 : -1;
        const results = [];
        for (const m of moves) {
            const undo = board._makeMove(m);
            const score = -this._negamax(board, depth, -INF, INF) * color;
            board._unmakeMove(undo);
            results.push({ move: m, score: score });
        }
        results.sort((a, b) => b.score - a.score);
        return results;
    };

    FlipAI.prototype.resetStats = function () {
        this.nodes = 0;
        this.pruned = 0;
        this.elapsedMs = 0;
    };

    global.FlipAI = FlipAI;
})(typeof window !== 'undefined' ? window : globalThis);
