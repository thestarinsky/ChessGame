/**
 * 国际象棋 - AI引擎
 * 实现 Minimax + Alpha-Beta 剪枝算法
 *
 * 支持特性:
 *   - 深度可配置搜索
 *   - Alpha-Beta 剪枝
 *   - 走法排序启发（MVV-LVA + 优先吃王）
 *   - 静态局面评估（子力 + 位置表）
 *   - 性能统计（节点数、剪枝数、用时）
 */
(function (global) {
    'use strict';

    const INF = 1000000;

    function ChessAI(options) {
        options = options || {};
        this.depth = options.depth || 3;
        this.useAlphaBeta = options.useAlphaBeta !== false;
        this.moveSortHeuristic = options.moveSortHeuristic !== false;
        // 统计
        this.nodes = 0;
        this.pruned = 0;
        this.elapsedMs = 0;
        this.bestMove = null;
        this.bestScore = 0;
    }

    // 走法排序：优先吃子（MVV-LVA 简化版）
    ChessAI.prototype._orderMoves = function (moves) {
        if (!this.moveSortHeuristic) return moves;
        return moves.map(m => {
            let score = 0;
            if (m.captured) {
                score += 10 * global.ChessBoard.PIECE_VALUE[m.captured.type] - global.ChessBoard.PIECE_VALUE[m.piece.type];
            }
            if (m.promotion) score += 800;
            if (m.castle) score += 50;
            return { move: m, score: score };
        }).sort((a, b) => b.score - a.score).map(x => x.move);
    };

    /**
     * 在指定棋盘上搜索最佳走法
     * @param {ChessBoard} board
     * @param {number} [depth] 可选，覆盖默认深度
     * @returns {{ move, score, nodes, pruned, elapsedMs, pv }}
     */
    ChessAI.prototype.search = function (board, depth) {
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

    // Negamax 递归
    ChessAI.prototype._negamax = function (board, depth, alpha, beta) {
        this.nodes++;
        const status = board.getStatus();
        if (status.status === 'checkmate') {
            // 被将死：负无穷（注意是当前轮被将死）
            return -INF + (this.depth - depth); // 浅层将死更优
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
            // 纯 Minimax（无剪枝）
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
     * 获取所有走法及其评估（用于训练数据收集）
     */
    ChessAI.prototype.evaluateAllMoves = function (board, depth) {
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

    /**
     * 重置统计
     */
    ChessAI.prototype.resetStats = function () {
        this.nodes = 0;
        this.pruned = 0;
        this.elapsedMs = 0;
    };

    global.ChessAI = ChessAI;
})(typeof window !== 'undefined' ? window : globalThis);
