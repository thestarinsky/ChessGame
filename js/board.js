/**
 * 国际象棋 - 棋盘与规则引擎
 * 纯逻辑实现，与DOM解耦，可在浏览器或Node.js运行
 *
 * 坐标系:
 *   board[r][c], r=0 表示第8横线(黑方底线), r=7 表示第1横线(白方底线)
 *   c=0 表示a线, c=7 表示h线
 *   代数坐标: 'a1' 到 'h8'
 * 棋子: { type: 'P|N|B|R|Q|K', color: 'w|b' } 或 null
 */
(function (global) {
    'use strict';

    const FILES = 'abcdefgh';
    const PIECE_SYMBOL = {
        w: { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙' },
        b: { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' },
    };
    const PIECE_VALUE = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 };
    // 位置奖励表（白方视角，黑方需翻转）
    const PST = {
        P: [
            [0,  0,  0,  0,  0,  0,  0,  0],
            [50, 50, 50, 50, 50, 50, 50, 50],
            [10, 10, 20, 30, 30, 20, 10, 10],
            [5,  5, 10, 25, 25, 10,  5,  5],
            [0,  0,  0, 20, 20,  0,  0,  0],
            [5, -5,-10,  0,  0,-10, -5,  5],
            [5, 10, 10,-20,-20, 10, 10,  5],
            [0,  0,  0,  0,  0,  0,  0,  0],
        ],
        N: [
            [-50,-40,-30,-30,-30,-30,-40,-50],
            [-40,-20,  0,  0,  0,  0,-20,-40],
            [-30,  0, 10, 15, 15, 10,  0,-30],
            [-30,  5, 15, 20, 20, 15,  5,-30],
            [-30,  0, 15, 20, 20, 15,  0,-30],
            [-30,  5, 10, 15, 15, 10,  5,-30],
            [-40,-20,  0,  5,  5,  0,-20,-40],
            [-50,-40,-30,-30,-30,-30,-40,-50],
        ],
        B: [
            [-20,-10,-10,-10,-10,-10,-10,-20],
            [-10,  0,  0,  0,  0,  0,  0,-10],
            [-10,  0,  5, 10, 10,  5,  0,-10],
            [-10,  5,  5, 10, 10,  5,  5,-10],
            [-10,  0, 10, 10, 10, 10,  0,-10],
            [-10,  5, 10, 10, 10, 10,  5,-10],
            [-10,  0,  5,  0,  0,  5,  0,-10],
            [-20,-10,-10,-10,-10,-10,-10,-20],
        ],
        R: [
            [0,  0,  0,  0,  0,  0,  0,  0],
            [5, 10, 10, 10, 10, 10, 10,  5],
            [-5,  0,  0,  0,  0,  0,  0, -5],
            [-5,  0,  0,  0,  0,  0,  0, -5],
            [-5,  0,  0,  0,  0,  0,  0, -5],
            [-5,  0,  0,  0,  0,  0,  0, -5],
            [-5,  0,  0,  0,  0,  0,  0, -5],
            [0,  0,  0,  5,  5,  0,  0,  0],
        ],
        Q: [
            [-20,-10,-10, -5, -5,-10,-10,-20],
            [-10,  0,  0,  0,  0,  0,  0,-10],
            [-10,  0,  5,  5,  5,  5,  0,-10],
            [-5,   0,  5,  5,  5,  5,  0, -5],
            [0,    0,  5,  5,  5,  5,  0, -5],
            [-10,  5,  5,  5,  5,  5,  0,-10],
            [-10,  0,  5,  0,  0,  0,  0,-10],
            [-20,-10,-10, -5, -5,-10,-10,-20],
        ],
        K: [
            [-30,-40,-40,-50,-50,-40,-40,-30],
            [-30,-40,-40,-50,-50,-40,-40,-30],
            [-30,-40,-40,-50,-50,-40,-40,-30],
            [-30,-40,-40,-50,-50,-40,-40,-30],
            [-20,-30,-30,-40,-40,-30,-30,-20],
            [-10,-20,-20,-20,-20,-20,-20,-10],
            [20, 20,  0,  0,  0,  0, 20, 20], // 白王鼓励王翼王车易位
            [20, 30, 10,  0,  0, 10, 30, 20],
        ],
    };

    // ============ 工具函数 ============
    function inBounds(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
    function squareName(r, c) { return FILES[c] + (8 - r); }
    function parseSquare(name) {
        return { r: 8 - parseInt(name[1], 10), c: FILES.indexOf(name[0]) };
    }
    function cloneBoard(board) {
        return board.map(row => row.map(p => p ? { type: p.type, color: p.color } : null));
    }
    function opposite(color) { return color === 'w' ? 'b' : 'w'; }

    // ============ ChessBoard 类 ============
    function ChessBoard(fen) {
        this.reset(fen);
    }

    // 初始FEN
    ChessBoard.START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

    ChessBoard.prototype.reset = function (fen) {
        fen = fen || ChessBoard.START_FEN;
        this.loadFEN(fen);
        this.history = [];
        this._listeners = { move: [], gameover: [], check: [], reset: [] };
        this._emit('reset', { fen: fen });
    };

    ChessBoard.prototype.loadFEN = function (fen) {
        const parts = fen.trim().split(/\s+/);
        const rows = parts[0].split('/');
        this.board = [];
        for (let r = 0; r < 8; r++) {
            const row = [];
            let c = 0;
            for (const ch of rows[r]) {
                if (/\d/.test(ch)) {
                    for (let k = 0; k < parseInt(ch, 10); k++) { row.push(null); c++; }
                } else {
                    row.push({ type: ch.toUpperCase(), color: ch === ch.toUpperCase() ? 'w' : 'b' });
                    c++;
                }
            }
            this.board.push(row);
        }
        this.turn = parts[1] || 'w';
        this.castling = parts[2] || '-';
        this.enPassant = parts[3] && parts[3] !== '-' ? parseSquare(parts[3]) : null;
        this.halfMove = parseInt(parts[4] || '0', 10);
        this.fullMove = parseInt(parts[5] || '1', 10);
    };

    ChessBoard.prototype.toFEN = function () {
        let rows = [];
        for (let r = 0; r < 8; r++) {
            let row = '', empty = 0;
            for (let c = 0; c < 8; c++) {
                const p = this.board[r][c];
                if (!p) { empty++; }
                else {
                    if (empty) { row += empty; empty = 0; }
                    row += p.color === 'w' ? p.type : p.type.toLowerCase();
                }
            }
            if (empty) row += empty;
            rows.push(row);
        }
        const ep = this.enPassant ? squareName(this.enPassant.r, this.enPassant.c) : '-';
        return rows.join('/') + ' ' + this.turn + ' ' + this.castling + ' ' + ep + ' ' + this.halfMove + ' ' + this.fullMove;
    };

    ChessBoard.prototype.get = function (r, c) { return inBounds(r, c) ? this.board[r][c] : null; };

    ChessBoard.prototype.findKing = function (color) {
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = this.board[r][c];
                if (p && p.type === 'K' && p.color === color) return { r: r, c: c };
            }
        }
        return null;
    };

    // ============ 走法生成 ============
    // 生成伪合法走法（不检查是否使己方王被将军）
    ChessBoard.prototype._genPseudoMoves = function (color) {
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

    ChessBoard.prototype._genPieceMoves = function (r, c, piece, moves) {
        const self = this;
        switch (piece.type) {
            case 'P': this._pawnMoves(r, c, piece, moves); break;
            case 'N': this._stepMoves(r, c, piece, moves, [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]); break;
            case 'K': this._stepMoves(r, c, piece, moves, [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]);
                      this._castlingMoves(r, c, piece, moves); break;
            case 'B': this._slideMoves(r, c, piece, moves, [[-1,-1],[-1,1],[1,-1],[1,1]]); break;
            case 'R': this._slideMoves(r, c, piece, moves, [[-1,0],[1,0],[0,-1],[0,1]]); break;
            case 'Q': this._slideMoves(r, c, piece, moves, [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]); break;
        }
    };

    ChessBoard.prototype._pawnMoves = function (r, c, piece, moves) {
        const dir = piece.color === 'w' ? -1 : 1; // 白方向上(r减)
        const startRank = piece.color === 'w' ? 6 : 1;
        const promoRank = piece.color === 'w' ? 0 : 7;
        // 前进1
        if (inBounds(r + dir, c) && !this.board[r + dir][c]) {
            this._addPawnMove(moves, r, c, r + dir, c, piece, promoRank);
            // 前进2
            if (r === startRank && !this.board[r + 2 * dir][c]) {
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
                moves.push({ from: { r: r, c: c }, to: { r: nr, c: nc }, piece: piece, enPassant: true, captured: { type: 'P', color: opposite(piece.color) } });
            }
        }
    };

    ChessBoard.prototype._addPawnMove = function (moves, fr, fc, tr, tc, piece, promoRank, captured) {
        if (tr === promoRank) {
            for (const promo of ['Q', 'R', 'B', 'N']) {
                moves.push({ from: { r: fr, c: fc }, to: { r: tr, c: tc }, piece: piece, captured: captured, promotion: promo });
            }
        } else {
            moves.push({ from: { r: fr, c: fc }, to: { r: tr, c: tc }, piece: piece, captured: captured });
        }
    };

    ChessBoard.prototype._stepMoves = function (r, c, piece, moves, offsets) {
        for (const [dr, dc] of offsets) {
            const nr = r + dr, nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const target = this.board[nr][nc];
            if (!target || target.color !== piece.color) {
                moves.push({ from: { r: r, c: c }, to: { r: nr, c: nc }, piece: piece, captured: target });
            }
        }
    };

    ChessBoard.prototype._slideMoves = function (r, c, piece, moves, dirs) {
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

    ChessBoard.prototype._castlingMoves = function (r, c, piece, moves) {
        if (this._isSquareAttacked(r, c, opposite(piece.color))) return; // 王在被攻击时不能易位
        const rank = piece.color === 'w' ? 7 : 0;
        const kingside = piece.color === 'w' ? 'K' : 'k';
        const queenside = piece.color === 'w' ? 'Q' : 'q';
        // 王翼
        if (this.castling.indexOf(kingside) >= 0 &&
            !this.board[rank][5] && !this.board[rank][6] &&
            this.board[rank][7] && this.board[rank][7].type === 'R' && this.board[rank][7].color === piece.color &&
            !this._isSquareAttacked(rank, 5, opposite(piece.color)) &&
            !this._isSquareAttacked(rank, 6, opposite(piece.color))) {
            moves.push({ from: { r: r, c: c }, to: { r: rank, c: 6 }, piece: piece, castle: 'K' });
        }
        // 后翼
        if (this.castling.indexOf(queenside) >= 0 &&
            !this.board[rank][1] && !this.board[rank][2] && !this.board[rank][3] &&
            this.board[rank][0] && this.board[rank][0].type === 'R' && this.board[rank][0].color === piece.color &&
            !this._isSquareAttacked(rank, 2, opposite(piece.color)) &&
            !this._isSquareAttacked(rank, 3, opposite(piece.color))) {
            moves.push({ from: { r: r, c: c }, to: { r: rank, c: 2 }, piece: piece, castle: 'Q' });
        }
    };

    // 判断某格是否被指定颜色攻击
    ChessBoard.prototype._isSquareAttacked = function (r, c, byColor) {
        // 兵
        const pawnDir = byColor === 'w' ? 1 : -1; // 攻击方向：白兵向上攻击，对应被攻击方r+pawnDir
        for (const dc of [-1, 1]) {
            const pr = r + pawnDir, pc = c + dc;
            if (inBounds(pr, pc)) {
                const p = this.board[pr][pc];
                if (p && p.color === byColor && p.type === 'P') return true;
            }
        }
        // 马
        const knightOffs = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
        for (const [dr, dc] of knightOffs) {
            const nr = r + dr, nc = c + dc;
            if (inBounds(nr, nc)) {
                const p = this.board[nr][nc];
                if (p && p.color === byColor && p.type === 'N') return true;
            }
        }
        // 王（相邻格）
        const kingOffs = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
        for (const [dr, dc] of kingOffs) {
            const nr = r + dr, nc = c + dc;
            if (inBounds(nr, nc)) {
                const p = this.board[nr][nc];
                if (p && p.color === byColor && p.type === 'K') return true;
            }
        }
        // 滑动: 直线(车/后)
        const rookDirs = [[-1,0],[1,0],[0,-1],[0,1]];
        for (const [dr, dc] of rookDirs) {
            let nr = r + dr, nc = c + dc;
            while (inBounds(nr, nc)) {
                const p = this.board[nr][nc];
                if (p) {
                    if (p.color === byColor && (p.type === 'R' || p.type === 'Q')) return true;
                    break;
                }
                nr += dr; nc += dc;
            }
        }
        // 滑动: 斜线(象/后)
        const bishopDirs = [[-1,-1],[-1,1],[1,-1],[1,1]];
        for (const [dr, dc] of bishopDirs) {
            let nr = r + dr, nc = c + dc;
            while (inBounds(nr, nc)) {
                const p = this.board[nr][nc];
                if (p) {
                    if (p.color === byColor && (p.type === 'B' || p.type === 'Q')) return true;
                    break;
                }
                nr += dr; nc += dc;
            }
        }
        return false;
    };

    ChessBoard.prototype.isInCheck = function (color) {
        const k = this.findKing(color);
        if (!k) return false;
        return this._isSquareAttacked(k.r, k.c, opposite(color));
    };

    // 生成所有合法走法
    ChessBoard.prototype.generateLegalMoves = function (color) {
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

    // 执行走法（内部，不检查合法性），返回undo信息
    ChessBoard.prototype._makeMove = function (m) {
        const undo = {
            move: m,
            board: cloneBoard(this.board),
            turn: this.turn,
            castling: this.castling,
            enPassant: this.enPassant ? { r: this.enPassant.r, c: this.enPassant.c } : null,
            halfMove: this.halfMove,
            fullMove: this.fullMove,
        };
        const piece = this.board[m.from.r][m.from.c];
        // 移动棋子
        this.board[m.to.r][m.to.c] = piece;
        this.board[m.from.r][m.from.c] = null;
        // 升变
        if (m.promotion) {
            this.board[m.to.r][m.to.c] = { type: m.promotion, color: piece.color };
        }
        // 吃过路兵
        if (m.enPassant) {
            const capR = m.from.r; // 被吃的兵与起点同行
            this.board[capR][m.to.c] = null;
        }
        // 王车易位
        if (m.castle) {
            const rank = m.from.r;
            if (m.castle === 'K') {
                this.board[rank][5] = this.board[rank][7];
                this.board[rank][7] = null;
            } else {
                this.board[rank][3] = this.board[rank][0];
                this.board[rank][0] = null;
            }
        }
        // 更新王车易位权限
        let newCastling = this.castling;
        if (piece.type === 'K') {
            const w = piece.color === 'w' ? 'KQ' : 'kq';
            newCastling = newCastling.split('').filter(ch => w.indexOf(ch) < 0).join('') || '-';
        } else if (piece.type === 'R') {
            const rank = piece.color === 'w' ? 7 : 0;
            const rookChar = m.from.c === 0 ? (piece.color === 'w' ? 'Q' : 'q')
                          : m.from.c === 7 ? (piece.color === 'w' ? 'K' : 'k') : null;
            if (rookChar && m.from.r === rank) {
                newCastling = newCastling.split('').filter(ch => ch !== rookChar).join('') || '-';
            }
        }
        // 如果被吃的是车，更新权限
        if (m.captured && m.captured.type === 'R') {
            const rank = m.captured.color === 'w' ? 7 : 0;
            const rookChar = m.to.c === 0 ? (m.captured.color === 'w' ? 'Q' : 'q')
                          : m.to.c === 7 ? (m.captured.color === 'w' ? 'K' : 'k') : null;
            if (rookChar && m.to.r === rank) {
                newCastling = newCastling.split('').filter(ch => ch !== rookChar).join('') || '-';
            }
        }
        this.castling = newCastling;
        // 更新过路兵目标
        if (m.double) {
            this.enPassant = { r: (m.from.r + m.to.r) / 2, c: m.from.c };
        } else {
            this.enPassant = null;
        }
        // 半步/全步计数
        if (piece.type === 'P' || m.captured) this.halfMove = 0; else this.halfMove++;
        if (this.turn === 'b') this.fullMove++;
        this.turn = opposite(this.turn);
        return undo;
    };

    ChessBoard.prototype._unmakeMove = function (undo) {
        this.board = undo.board;
        this.turn = undo.turn;
        this.castling = undo.castling;
        this.enPassant = undo.enPassant;
        this.halfMove = undo.halfMove;
        this.fullMove = undo.fullMove;
    };

    // 公开执行走法（含历史记录），返回是否成功
    ChessBoard.prototype.move = function (m) {
        if (m.legal !== true) {
            // 验证合法性
            const legal = this.generateLegalMoves(this.turn);
            const found = legal.find(lm =>
                lm.from.r === m.from.r && lm.from.c === m.from.c &&
                lm.to.r === m.to.r && lm.to.c === m.to.c &&
                (lm.promotion || null) === (m.promotion || null)
            );
            if (!found) return null;
            Object.assign(m, found); // 拷贝完整字段
        }
        const undo = this._makeMove(m);
        this.history.push(undo);
        const color = opposite(this.turn); // 已切换，所以是刚走的一方
        const inCheck = this.isInCheck(this.turn);
        const noMoves = this.generateLegalMoves(this.turn).length === 0;
        let status = 'ongoing';
        if (noMoves && inCheck) status = 'checkmate';
        else if (noMoves && !inCheck) status = 'stalemate';
        else if (this.halfMove >= 100) status = 'fifty-move';
        const event = {
            move: m,
            fen: this.toFEN(),
            turn: this.turn,
            inCheck: inCheck,
            status: status,
            moveSan: this.moveToSan(m),
        };
        if (status === 'checkmate' || status === 'stalemate' || status === 'fifty-move') {
            this._emit('gameover', event);
        } else if (inCheck) {
            this._emit('check', event);
        }
        this._emit('move', event);
        return event;
    };

    ChessBoard.prototype.undo = function () {
        if (this.history.length === 0) return false;
        const undo = this.history.pop();
        this._unmakeMove(undo);
        return true;
    };

    // 简化SAN（用于显示）
    ChessBoard.prototype.moveToSan = function (m) {
        if (m.castle === 'K') return 'O-O';
        if (m.castle === 'Q') return 'O-O-O';
        const piece = m.piece;
        let san = '';
        if (piece.type !== 'P') san += piece.type;
        if (m.captured || m.enPassant) {
            if (piece.type === 'P') san += FILES[m.from.c];
            san += 'x';
        }
        san += squareName(m.to.r, m.to.c);
        if (m.promotion) san += '=' + m.promotion;
        // 简化：不检测将军符号（避免递归）
        return san;
    };

    // 局面评估（白方为正）
    ChessBoard.prototype.evaluate = function () {
        let score = 0;
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = this.board[r][c];
                if (!p) continue;
                const val = PIECE_VALUE[p.type];
                const pst = PST[p.type];
                const pstVal = p.color === 'w' ? pst[r][c] : pst[7 - r][c];
                const total = val + pstVal;
                score += p.color === 'w' ? total : -total;
            }
        }
        return score;
    };

    // 游戏状态
    ChessBoard.prototype.getStatus = function () {
        const moves = this.generateLegalMoves(this.turn);
        const inCheck = this.isInCheck(this.turn);
        let status = 'ongoing';
        if (moves.length === 0) status = inCheck ? 'checkmate' : 'stalemate';
        else if (this.halfMove >= 100) status = 'fifty-move';
        return { status: status, inCheck: inCheck, legalMoves: moves, turn: this.turn };
    };

    // 事件
    ChessBoard.prototype.on = function (e, cb) { if (this._listeners[e]) this._listeners[e].push(cb); return this; };
    ChessBoard.prototype.off = function (e, cb) {
        if (!this._listeners[e]) return this;
        this._listeners[e] = this._listeners[e].filter(f => f !== cb);
        return this;
    };
    ChessBoard.prototype._emit = function (e, p) {
        const arr = this._listeners[e] || [];
        for (const cb of arr) { try { cb(p); } catch (err) { console.error(err); } }
    };

    ChessBoard.FILES = FILES;
    ChessBoard.PIECE_SYMBOL = PIECE_SYMBOL;
    ChessBoard.PIECE_VALUE = PIECE_VALUE;
    ChessBoard.squareName = squareName;
    ChessBoard.parseSquare = parseSquare;
    ChessBoard.inBounds = inBounds;

    global.ChessBoard = ChessBoard;
})(typeof window !== 'undefined' ? window : globalThis);
