/**
 * 翻棋模式 - 棋盘与规则引擎
 * 纯逻辑实现，与DOM解耦，可在浏览器或Node.js运行
 *
 * 规则:
 *   - 32枚棋子保持标准国际象棋数量
 *   - 王(K)和后(Q)始终可见，移动方式不变
 *   - 其余28枚棋子(车/象/马/兵)开局背面朝上，真实类型随机打乱
 *   - 翻转前：棋子按其起始格对应的标准棋子类型移动(posType)
 *   - 移动一步后翻转：揭示真实类型(trueType)，之后按真实类型移动
 *   - 王车易位：禁用（车的真实类型未知）
 *   - 吃过路兵：仅对当前以兵的方式移动的棋子有效
 *   - 升变：以兵的方式到达末行时升变，升变后棋子变为所选类型(可见)
 *
 * 坐标系:
 *   board[r][c], r=0 表示第8横线(黑方底线), r=7 表示第1横线(白方底线)
 *   c=0 表示a线, c=7 表示h线
 *
 * 棋子结构:
 *   { type, trueType, posType, flipped, color, moved }
 *   - type: 'K'|'Q' (仅K/Q), 其他为null
 *   - trueType: 真实类型 'P'|'N'|'B'|'R' (K/Q为自身)
 *   - posType: 位置对应类型 'P'|'N'|'B'|'R'|'Q'|'K'
 *   - flipped: 是否已翻转
 *   - color: 'w'|'b'
 *   - moved: 是否移动过(用于兵的双步)
 */
(function (global) {
    'use strict';

    const FILES = 'abcdefgh';
    const PIECE_SYMBOL = {
        w: { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙' },
        b: { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' },
    };
    const PIECE_VALUE = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 };
    const BACK_RANK = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R']; // 标准后排

    // ============ 工具函数 ============
    function inBounds(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
    function squareName(r, c) { return FILES[c] + (8 - r); }
    function parseSquare(name) {
        return { r: 8 - parseInt(name[1], 10), c: FILES.indexOf(name[0]) };
    }
    function opposite(color) { return color === 'w' ? 'b' : 'w'; }

    /**
     * 获取棋子的有效移动类型
     * K/Q: 始终为自身类型
     * 已翻转: trueType
     * 未翻转: posType
     */
    function effectiveType(piece) {
        if (!piece) return null;
        if (piece.type === 'K' || piece.type === 'Q') return piece.type;
        return piece.flipped ? piece.trueType : piece.posType;
    }

    function clonePiece(p) {
        if (!p) return null;
        return {
            type: p.type || null,
            trueType: p.trueType,
            posType: p.posType,
            flipped: p.flipped,
            color: p.color,
            moved: p.moved,
        };
    }

    function cloneBoard(board) {
        return board.map(row => row.map(clonePiece));
    }

    // ============ FlipBoard 类 ============
    function FlipBoard() {
        this._listeners = { move: [], gameover: [], check: [], reset: [], flip: [] };
        this.reset();
    }

    FlipBoard.prototype.reset = function () {
        this._setupPieces();
        this.turn = 'w';
        this.history = [];
        this.enPassant = null;
        this.halfMove = 0;
        this.fullMove = 1;
        this.gameOver = false;
        this._emit('reset', {});
        return this.getObservation();
    };

    /**
     * 初始化棋子：标准起始位置，真实类型随机打乱
     */
    FlipBoard.prototype._setupPieces = function () {
        this.board = [];
        for (let r = 0; r < 8; r++) {
            this.board.push(new Array(8).fill(null));
        }
        // 黑方后排 (r=0)
        for (let c = 0; c < 8; c++) {
            const pt = BACK_RANK[c];
            this.board[0][c] = this._createPiece(pt, 'b');
        }
        // 黑方兵 (r=1)
        for (let c = 0; c < 8; c++) {
            this.board[1][c] = this._createPiece('P', 'b');
        }
        // 白方兵 (r=6)
        for (let c = 0; c < 8; c++) {
            this.board[6][c] = this._createPiece('P', 'w');
        }
        // 白方后排 (r=7)
        for (let c = 0; c < 8; c++) {
            const pt = BACK_RANK[c];
            this.board[7][c] = this._createPiece(pt, 'w');
        }
        // 随机分配真实类型
        this._shuffleTrueTypes();
    };

    /**
     * 创建棋子
     * K/Q: 始终可见，trueType=type
     * 其他: 未翻转，trueType稍后由shuffle分配
     */
    FlipBoard.prototype._createPiece = function (posType, color) {
        if (posType === 'K' || posType === 'Q') {
            return {
                type: posType,
                trueType: posType,
                posType: posType,
                flipped: true,
                color: color,
                moved: false,
            };
        }
        return {
            type: null,
            trueType: null, // 待分配
            posType: posType,
            flipped: false,
            color: color,
            moved: false,
        };
    };

    /**
     * 随机打乱非K/Q棋子的真实类型
     * 每方: 2R + 2B + 2N + 8P = 14枚
     */
    FlipBoard.prototype._shuffleTrueTypes = function () {
        const trueTypePool = ['R', 'R', 'B', 'B', 'N', 'N', 'P', 'P', 'P', 'P', 'P', 'P', 'P', 'P'];

        ['w', 'b'].forEach(color => {
            // 收集该颜色所有非K/Q棋子
            const pieces = [];
            for (let r = 0; r < 8; r++) {
                for (let c = 0; c < 8; c++) {
                    const p = this.board[r][c];
                    if (p && p.color === color && p.type !== 'K' && p.type !== 'Q') {
                        pieces.push(p);
                    }
                }
            }
            // 打乱类型池
            const pool = [...trueTypePool];
            for (let i = pool.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [pool[i], pool[j]] = [pool[j], pool[i]];
            }
            // 分配
            for (let i = 0; i < pieces.length; i++) {
                pieces[i].trueType = pool[i];
            }
        });
    };

    FlipBoard.prototype.get = function (r, c) { return inBounds(r, c) ? this.board[r][c] : null; };

    FlipBoard.prototype.findKing = function (color) {
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = this.board[r][c];
                if (p && p.type === 'K' && p.color === color) return { r: r, c: c };
            }
        }
        return null;
    };

    // ============ 走法生成 ============
    FlipBoard.prototype._genPseudoMoves = function (color) {
        const moves = [];
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = this.board[r][c];
                if (!p || p.color !== color) continue;
                this._genPieceMoves(r, c, p, moves);
            }
        }
        return moves;
    };

    FlipBoard.prototype._genPieceMoves = function (r, c, piece, moves) {
        const effType = effectiveType(piece);
        switch (effType) {
            case 'P': this._pawnMoves(r, c, piece, moves); break;
            case 'N': this._stepMoves(r, c, piece, moves, [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]); break;
            case 'K': this._stepMoves(r, c, piece, moves, [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]); break;
            case 'B': this._slideMoves(r, c, piece, moves, [[-1,-1],[-1,1],[1,-1],[1,1]]); break;
            case 'R': this._slideMoves(r, c, piece, moves, [[-1,0],[1,0],[0,-1],[0,1]]); break;
            case 'Q': this._slideMoves(r, c, piece, moves, [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]); break;
        }
    };

    FlipBoard.prototype._pawnMoves = function (r, c, piece, moves) {
        const dir = piece.color === 'w' ? -1 : 1;
        const startRank = piece.color === 'w' ? 6 : 1;
        const promoRank = piece.color === 'w' ? 0 : 7;
        const effType = effectiveType(piece);

        // 前进1
        if (inBounds(r + dir, c) && !this.board[r + dir][c]) {
            this._addPawnMove(moves, r, c, r + dir, c, piece, promoRank);
            // 前进2 (仅未移动过且在起始位置)
            if (r === startRank && !piece.moved && !this.board[r + 2 * dir][c]) {
                moves.push({ from: { r: r, c: c }, to: { r: r + 2 * dir, c: c }, piece: piece, double: true });
            }
        }
        // 斜吃
        for (const dc of [-1, 1]) {
            const nr = r + dir, nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const target = this.board[nr][nc];
            if (target && target.color !== piece.color) {
                this._addPawnMove(moves, r, c, nr, nc, piece, promoRank, target);
            }
            // 吃过路兵
            if (this.enPassant && this.enPassant.r === nr && this.enPassant.c === nc) {
                moves.push({
                    from: { r: r, c: c }, to: { r: nr, c: nc },
                    piece: piece, enPassant: true,
                    captured: { type: null, trueType: 'P', color: opposite(piece.color) }
                });
            }
        }
    };

    FlipBoard.prototype._addPawnMove = function (moves, fr, fc, tr, tc, piece, promoRank, captured) {
        if (tr === promoRank) {
            for (const promo of ['Q', 'R', 'B', 'N']) {
                moves.push({ from: { r: fr, c: fc }, to: { r: tr, c: tc }, piece: piece, captured: captured, promotion: promo });
            }
        } else {
            moves.push({ from: { r: fr, c: fc }, to: { r: tr, c: tc }, piece: piece, captured: captured });
        }
    };

    FlipBoard.prototype._stepMoves = function (r, c, piece, moves, offsets) {
        for (const [dr, dc] of offsets) {
            const nr = r + dr, nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const target = this.board[nr][nc];
            if (!target || target.color !== piece.color) {
                moves.push({ from: { r: r, c: c }, to: { r: nr, c: nc }, piece: piece, captured: target });
            }
        }
    };

    FlipBoard.prototype._slideMoves = function (r, c, piece, moves, dirs) {
        for (const [dr, dc] of dirs) {
            let nr = r + dr, nc = c + dc;
            while (inBounds(nr, nc)) {
                const target = this.board[nr][nc];
                if (!target) {
                    moves.push({ from: { r: r, c: c }, to: { r: nr, c: nc }, piece: piece });
                } else {
                    if (target.color !== piece.color) {
                        moves.push({ from: { r: r, c: c }, to: { r: nr, c: nc }, piece: piece, captured: target });
                    }
                    break;
                }
                nr += dr; nc += dc;
            }
        }
    };

    // ============ 攻击检测 ============
    FlipBoard.prototype._isSquareAttacked = function (r, c, byColor) {
        // 兵
        const pawnDir = byColor === 'w' ? 1 : -1;
        for (const dc of [-1, 1]) {
            const pr = r + pawnDir, pc = c + dc;
            if (inBounds(pr, pc)) {
                const p = this.board[pr][pc];
                if (p && p.color === byColor && effectiveType(p) === 'P') return true;
            }
        }
        // 马
        const knightOffs = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
        for (const [dr, dc] of knightOffs) {
            const nr = r + dr, nc = c + dc;
            if (inBounds(nr, nc)) {
                const p = this.board[nr][nc];
                if (p && p.color === byColor && effectiveType(p) === 'N') return true;
            }
        }
        // 王(相邻格)
        const kingOffs = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
        for (const [dr, dc] of kingOffs) {
            const nr = r + dr, nc = c + dc;
            if (inBounds(nr, nc)) {
                const p = this.board[nr][nc];
                if (p && p.color === byColor && effectiveType(p) === 'K') return true;
            }
        }
        // 直线滑动(车/后)
        const rookDirs = [[-1,0],[1,0],[0,-1],[0,1]];
        for (const [dr, dc] of rookDirs) {
            let nr = r + dr, nc = c + dc;
            while (inBounds(nr, nc)) {
                const p = this.board[nr][nc];
                if (p) {
                    const et = effectiveType(p);
                    if (p.color === byColor && (et === 'R' || et === 'Q')) return true;
                    break;
                }
                nr += dr; nc += dc;
            }
        }
        // 斜线滑动(象/后)
        const bishopDirs = [[-1,-1],[-1,1],[1,-1],[1,1]];
        for (const [dr, dc] of bishopDirs) {
            let nr = r + dr, nc = c + dc;
            while (inBounds(nr, nc)) {
                const p = this.board[nr][nc];
                if (p) {
                    const et = effectiveType(p);
                    if (p.color === byColor && (et === 'B' || et === 'Q')) return true;
                    break;
                }
                nr += dr; nc += dc;
            }
        }
        return false;
    };

    FlipBoard.prototype.isInCheck = function (color) {
        const k = this.findKing(color);
        if (!k) return false;
        return this._isSquareAttacked(k.r, k.c, opposite(color));
    };

    // ============ 走法执行 ============
    FlipBoard.prototype.generateLegalMoves = function (color) {
        color = color || this.turn;
        const pseudo = this._genPseudoMoves(color);
        const legal = [];
        for (const m of pseudo) {
            const undo = this._makeMove(m);
            if (!this.isInCheck(color)) legal.push(m);
            this._unmakeMove(undo);
        }
        return legal;
    };

    FlipBoard.prototype._makeMove = function (m) {
        const undo = {
            move: m,
            board: cloneBoard(this.board),
            turn: this.turn,
            enPassant: this.enPassant ? { r: this.enPassant.r, c: this.enPassant.c } : null,
            halfMove: this.halfMove,
            fullMove: this.fullMove,
        };
        const piece = this.board[m.from.r][m.from.c];
        // 移动棋子
        this.board[m.to.r][m.to.c] = piece;
        this.board[m.from.r][m.from.c] = null;

        // 吃过路兵
        if (m.enPassant) {
            this.board[m.from.r][m.to.c] = null;
        }

        // 升变
        if (m.promotion) {
            this.board[m.to.r][m.to.c] = {
                type: m.promotion,
                trueType: m.promotion,
                posType: m.promotion,
                flipped: true,
                color: piece.color,
                moved: true,
            };
        }

        // 翻转机制：非K/Q棋子移动后翻转
        const movedPiece = this.board[m.to.r][m.to.c];
        if (movedPiece && movedPiece.type !== 'K' && movedPiece.type !== 'Q' && !movedPiece.flipped) {
            movedPiece.flipped = true;
            m.flipped = true; // 标记此步触发了翻转
        }
        if (movedPiece) movedPiece.moved = true;

        // 更新过路兵目标
        if (m.double) {
            this.enPassant = { r: (m.from.r + m.to.r) / 2, c: m.from.c };
        } else {
            this.enPassant = null;
        }

        // 计数
        const effType = effectiveType(piece);
        if (effType === 'P' || m.captured) this.halfMove = 0; else this.halfMove++;
        if (this.turn === 'b') this.fullMove++;
        this.turn = opposite(this.turn);
        return undo;
    };

    FlipBoard.prototype._unmakeMove = function (undo) {
        this.board = undo.board;
        this.turn = undo.turn;
        this.enPassant = undo.enPassant;
        this.halfMove = undo.halfMove;
        this.fullMove = undo.fullMove;
    };

    FlipBoard.prototype.move = function (m) {
        if (m.legal !== true) {
            const legal = this.generateLegalMoves(this.turn);
            const found = legal.find(lm =>
                lm.from.r === m.from.r && lm.from.c === m.from.c &&
                lm.to.r === m.to.r && lm.to.c === m.to.c &&
                (lm.promotion || null) === (m.promotion || null)
            );
            if (!found) return null;
            Object.assign(m, found);
        }
        const undo = this._makeMove(m);
        this.history.push(undo);
        const moverColor = opposite(this.turn);
        const inCheck = this.isInCheck(this.turn);
        const noMoves = this.generateLegalMoves(this.turn).length === 0;
        let status = 'ongoing';
        if (noMoves && inCheck) status = 'checkmate';
        else if (noMoves && !inCheck) status = 'stalemate';
        else if (this.halfMove >= 100) status = 'fifty-move';
        const event = {
            move: m,
            turn: this.turn,
            inCheck: inCheck,
            status: status,
            moveSan: this.moveToSan(m),
            flipped: m.flipped || false,
            revealedType: m.flipped ? this.board[m.to.r][m.to.c].trueType : null,
        };
        if (status === 'checkmate' || status === 'stalemate' || status === 'fifty-move') {
            this._emit('gameover', event);
        } else if (inCheck) {
            this._emit('check', event);
        }
        this._emit('move', event);
        if (m.flipped) this._emit('flip', event);
        return event;
    };

    FlipBoard.prototype.undo = function () {
        if (this.history.length === 0) return false;
        const undo = this.history.pop();
        this._unmakeMove(undo);
        return true;
    };

    FlipBoard.prototype.moveToSan = function (m) {
        const piece = m.piece;
        const effType = effectiveType(piece);
        let san = '';
        if (effType !== 'P') san += effType;
        if (m.captured || m.enPassant) {
            if (effType === 'P') san += FILES[m.from.c];
            san += 'x';
        }
        san += squareName(m.to.r, m.to.c);
        if (m.promotion) san += '=' + m.promotion;
        if (m.flipped) san += '~'; // 翻转标记
        return san;
    };

    // ============ 评估 ============
    FlipBoard.prototype.evaluate = function () {
        let score = 0;
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = this.board[r][c];
                if (!p) continue;
                const et = effectiveType(p);
                const val = PIECE_VALUE[et] || 0;
                // 翻转奖励：已翻转的棋子价值略高（信息已公开，更可控）
                const flipBonus = p.flipped ? 0 : 0;
                const total = val + flipBonus;
                score += p.color === 'w' ? total : -total;
            }
        }
        return score;
    };

    FlipBoard.prototype.getStatus = function () {
        const moves = this.generateLegalMoves(this.turn);
        const inCheck = this.isInCheck(this.turn);
        let status = 'ongoing';
        if (moves.length === 0) status = inCheck ? 'checkmate' : 'stalemate';
        else if (this.halfMove >= 100) status = 'fifty-move';
        return { status: status, inCheck: inCheck, legalMoves: moves, turn: this.turn };
    };

    // ============ 序列化 ============
    FlipBoard.prototype.toJSON = function () {
        return {
            board: this.board.map(row => row.map(p => p ? {
                type: p.type, trueType: p.trueType, posType: p.posType,
                flipped: p.flipped, color: p.color, moved: p.moved,
            } : null)),
            turn: this.turn,
            enPassant: this.enPassant,
            halfMove: this.halfMove,
            fullMove: this.fullMove,
        };
    };

    FlipBoard.prototype.loadJSON = function (data) {
        this.board = data.board.map(row => row.map(p => p ? {
            type: p.type || null, trueType: p.trueType, posType: p.posType,
            flipped: p.flipped, color: p.color, moved: p.moved,
        } : null));
        this.turn = data.turn;
        this.enPassant = data.enPassant;
        this.halfMove = data.halfMove;
        this.fullMove = data.fullMove;
    };

    FlipBoard.prototype.getObservation = function () {
        return {
            board: this.board.map(row => row.map(p => p ? {
                type: p.type, trueType: p.trueType, posType: p.posType,
                flipped: p.flipped, color: p.color, moved: p.moved,
            } : null)),
            turn: this.turn,
            enPassant: this.enPassant,
            halfMove: this.halfMove,
            fullMove: this.fullMove,
        };
    };

    // ============ 事件 ============
    FlipBoard.prototype.on = function (e, cb) { if (this._listeners[e]) this._listeners[e].push(cb); return this; };
    FlipBoard.prototype.off = function (e, cb) {
        if (!this._listeners[e]) return this;
        this._listeners[e] = this._listeners[e].filter(f => f !== cb);
        return this;
    };
    FlipBoard.prototype._emit = function (e, p) {
        const arr = this._listeners[e] || [];
        for (const cb of arr) { try { cb(p); } catch (err) { console.error(err); } }
    };

    // ============ 统计 ============
    FlipBoard.prototype.getPieceCounts = function () {
        const counts = { w: { P: 0, N: 0, B: 0, R: 0, Q: 0, K: 0 }, b: { P: 0, N: 0, B: 0, R: 0, Q: 0, K: 0 } };
        for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
            const p = this.board[r][c];
            if (!p) continue;
            const et = effectiveType(p);
            counts[p.color][et]++;
        }
        return counts;
    };

    FlipBoard.prototype.getFlippedCount = function () {
        let flipped = 0, total = 0;
        for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
            const p = this.board[r][c];
            if (!p || p.type === 'K' || p.type === 'Q') continue;
            total++;
            if (p.flipped) flipped++;
        }
        return { flipped, total };
    };

    // 暴露
    FlipBoard.FILES = FILES;
    FlipBoard.PIECE_SYMBOL = PIECE_SYMBOL;
    FlipBoard.PIECE_VALUE = PIECE_VALUE;
    FlipBoard.BACK_RANK = BACK_RANK;
    FlipBoard.squareName = squareName;
    FlipBoard.parseSquare = parseSquare;
    FlipBoard.inBounds = inBounds;
    FlipBoard.effectiveType = effectiveType;

    global.FlipBoard = FlipBoard;
})(typeof window !== 'undefined' ? window : globalThis);
