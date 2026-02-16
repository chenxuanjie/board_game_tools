import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Settings, Users, MousePointer2, Shuffle, Info, X, Dices } from 'lucide-react';

// Color palette for fingers and teams
const COLORS = [
  '#FF0055', // Red
  '#00FF99', // Green
  '#00CCFF', // Blue
  '#FFFF00', // Yellow
  '#FF9900', // Orange
  '#CC00FF', // Purple
  '#FF00CC', // Pink
  '#00FFCC', // Cyan
];

const TEAM_COLORS = ['#FF4444', '#4488FF', '#44FF44', '#FFFF44'];

const MODES = {
  PICKER: 'picker', // Select one winner
  TEAM: 'team',     // Split into 2 teams
  ORDER: 'order'    // Assign numbers 1, 2, 3...
};

export default function App() {
  const [mode, setMode] = useState(MODES.PICKER);
  const [gameState, setGameState] = useState('idle'); // idle, waiting, result
  const [touches, setTouches] = useState({});
  const [finalResult, setFinalResult] = useState(null); // Stores the snapshot of result
  const [showMenu, setShowMenu] = useState(false);
  
  const touchesRef = useRef({});
  const timerRef = useRef(null);
  const touchCountRef = useRef(0);
  const cooldownRef = useRef(false); // Prevents accidental reset immediately after result

  // --- Core Game Logic ---

  const triggerResult = useCallback(() => {
    const currentTouches = { ...touchesRef.current };
    const currentTouchIds = Object.keys(currentTouches);
    
    // Need at least 1 finger (usually 2, but 1 for testing)
    if (currentTouchIds.length < 1) {
        setGameState('idle');
        return;
    }

    if (navigator.vibrate) navigator.vibrate([100, 50, 100]);

    // Create a snapshot of the result
    const resultSnapshot = [];
    
    // Logic based on mode
    if (mode === MODES.PICKER) {
      const winnerId = currentTouchIds[Math.floor(Math.random() * currentTouchIds.length)];
      currentTouchIds.forEach(id => {
        const touch = currentTouches[id];
        resultSnapshot.push({
          ...touch,
          isWinner: id === winnerId,
          displayColor: id === winnerId ? '#00FF00' : '#444444', // Winner Green, Losers Dark Grey
          content: id === winnerId ? "👑" : null,
          scale: id === winnerId ? 1.5 : 0.8,
          opacity: id === winnerId ? 1 : 0.4
        });
      });
    } 
    else if (mode === MODES.TEAM) {
      const shuffledIds = [...currentTouchIds].sort(() => 0.5 - Math.random());
      const mid = Math.ceil(shuffledIds.length / 2);
      
      shuffledIds.forEach((id, index) => {
        const teamIndex = index < mid ? 0 : 1;
        const touch = currentTouches[id];
        resultSnapshot.push({
            ...touch,
            team: teamIndex,
            displayColor: TEAM_COLORS[teamIndex],
            content: teamIndex === 0 ? 'A' : 'B',
            scale: 1.3,
            opacity: 1
        });
      });
    }
    else if (mode === MODES.ORDER) {
      const shuffledIds = [...currentTouchIds].sort(() => 0.5 - Math.random());
      shuffledIds.forEach((id, index) => {
        const touch = currentTouches[id];
        resultSnapshot.push({
            ...touch,
            order: index + 1,
            displayColor: COLORS[index % COLORS.length],
            content: index + 1,
            scale: 1.3,
            opacity: 1
        });
      });
    }

    setFinalResult(resultSnapshot);
    setGameState('result');
    
    // Set cooldown to prevent immediate accidental reset
    cooldownRef.current = true;
    setTimeout(() => {
        cooldownRef.current = false;
    }, 1000);

  }, [mode]);

  const resetGame = useCallback(() => {
    // If we are in cooldown, ignore reset attempts
    if (cooldownRef.current) return;

    setGameState('idle');
    setFinalResult(null);
    setTouches({});
    touchesRef.current = {};
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const startWaitingTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setGameState('waiting');
    
    timerRef.current = setTimeout(() => {
      triggerResult();
    }, 2500); 
  }, [triggerResult]);


  // --- 统一输入处理 (支持 Mouse 和 Touch) ---

  const handleStart = useCallback((id, x, y) => {
    if (gameState === 'result') {
        if (!cooldownRef.current) resetGame();
        return;
    }

    // 分配颜色
    // Use a simple hash to keep color consistent for the same ID (if browser reuses IDs)
    const hashCode = (s) => {
        const str = String(s);
        let h = 0;
        for(let i = 0; i < str.length; i++) h = Math.imul(31, h) + str.charCodeAt(i) | 0;
        return h;
    }
    const colorIndex = (Math.abs(hashCode(id)) + Math.floor(Math.random() * 10)) % COLORS.length;
    
    const newTouch = { 
        id, x, y, 
        color: COLORS[colorIndex] 
    };

    touchesRef.current = { ...touchesRef.current, [id]: newTouch };
    setTouches({ ...touchesRef.current });

    // 只要有手指，就开始计时
    startWaitingTimer();
  }, [gameState, startWaitingTimer, resetGame]);

  const handleMove = useCallback((id, x, y) => {
    if (gameState === 'result') return;
    
    if (touchesRef.current[id]) {
        touchesRef.current[id] = { ...touchesRef.current[id], x, y };
        touchesRef.current = { ...touchesRef.current }; // Update ref object reference
        setTouches(touchesRef.current);
    }
  }, [gameState]);

  const handleEnd = useCallback((id) => {
    if (gameState === 'result') return; // 结果展示期间，松手不消失

    const newTouches = { ...touchesRef.current };
    delete newTouches[id];
    touchesRef.current = newTouches;
    setTouches(newTouches);

    const count = Object.keys(newTouches).length;
    if (count === 0) {
        if (timerRef.current) clearTimeout(timerRef.current);
        setGameState('idle');
    } else {
        // 还有人没松手，重置倒计时
        startWaitingTimer();
    }
  }, [gameState, startWaitingTimer]);


  // --- 原生事件监听绑定 ---

  useEffect(() => {
    const el = document.getElementById('interaction-layer');
    if (!el) return;

    // Touch Handlers
    const onTouchStart = (e) => {
        if (e.cancelable) e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            handleStart(t.identifier, t.clientX, t.clientY);
        }
    };

    const onTouchMove = (e) => {
        if (e.cancelable) e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            handleMove(t.identifier, t.clientX, t.clientY);
        }
    };

    const onTouchEnd = (e) => {
        if (e.cancelable) e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
            handleEnd(e.changedTouches[i].identifier);
        }
    };

    // Mouse Handlers (For Desktop Testing)
    const onMouseDown = (e) => {
        handleStart('mouse', e.clientX, e.clientY);
    };
    const onMouseMove = (e) => {
        if (e.buttons === 1) { 
            handleMove('mouse', e.clientX, e.clientY);
        }
    };
    const onMouseUp = (e) => {
        handleEnd('mouse');
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchEnd, { passive: false });
    
    el.addEventListener('mousedown', onMouseDown);
    el.addEventListener('mousemove', onMouseMove);
    el.addEventListener('mouseup', onMouseUp);

    return () => {
        el.removeEventListener('touchstart', onTouchStart);
        el.removeEventListener('touchmove', onTouchMove);
        el.removeEventListener('touchend', onTouchEnd);
        el.removeEventListener('touchcancel', onTouchEnd);
        el.removeEventListener('mousedown', onMouseDown);
        el.removeEventListener('mousemove', onMouseMove);
        el.removeEventListener('mouseup', onMouseUp);
        if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [handleStart, handleMove, handleEnd]);


  // Helper for rendering circles
  const renderCircles = () => {
    // If in result mode, use the snapshot data (static positions)
    // If in waiting/idle mode, use the live touch data (dynamic positions)
    const dataToRender = gameState === 'result' 
        ? finalResult 
        : Object.values(touches);

    if (!dataToRender) return null;

    return dataToRender.map((item) => {
      // Determine props based on whether it's a live touch or a result item
      const isResult = gameState === 'result';
      
      const displayColor = isResult ? item.displayColor : item.color;
      const content = isResult ? item.content : null;
      const scale = isResult ? item.scale : (gameState === 'waiting' ? 1.2 : 1);
      const opacity = isResult ? item.opacity : 1;
      const x = item.x;
      const y = item.y;
      const key = item.id;

      return (
        <div
          key={key}
          className={`absolute rounded-full flex items-center justify-center text-white font-bold pointer-events-none transition-all duration-500 ease-out`}
          style={{
            left: x,
            top: y,
            width: '100px',
            height: '100px',
            backgroundColor: displayColor,
            transform: `translate(-50%, -50%) scale(${scale})`,
            opacity: opacity,
            boxShadow: `0 0 25px ${displayColor}, inset 0 0 15px rgba(0,0,0,0.2)`,
            zIndex: isResult && item.isWinner ? 20 : 10
          }}
        >
          {/* Waiting Ring Animation */}
          {gameState === 'waiting' && !isResult && (
             <svg className="absolute w-full h-full rotate-[-90deg]">
               <circle
                 cx="50" cy="50" r="46"
                 fill="none"
                 stroke="white"
                 strokeWidth="4"
                 strokeDasharray="289"
                 strokeDashoffset="0"
                 className="animate-[dash_2.5s_linear_forwards]"
               />
             </svg>
          )}

          {/* Result Content (Crown, Number, Team Letter) */}
          <span className="text-4xl drop-shadow-md z-10 animate-in zoom-in duration-300">
            {content}
          </span>
        </div>
      );
    });
  };

  return (
    <div className="relative w-full h-screen bg-neutral-900 overflow-hidden select-none touch-none">
        <style>{`
          @keyframes dash {
            from { stroke-dashoffset: 289; }
            to { stroke-dashoffset: 0; }
          }
        `}</style>

      {/* Main Touch Layer */}
      {/* If result is shown, clicking anywhere (even not on circle) should reset, handled by touchstart */}
      <div 
        id="interaction-layer" 
        className="absolute inset-0 z-10 cursor-pointer"
        onContextMenu={(e) => e.preventDefault()}
      >
        {renderCircles()}
      </div>

      {/* Background Hints */}
      {gameState === 'idle' && Object.keys(touches).length === 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-0 opacity-40">
          
          {/* Title and Icon */}
          <div className="mb-8 flex flex-col items-center animate-pulse">
            <Dices size={64} className="text-neutral-500 mb-4" />
            <h1 className="text-5xl font-black tracking-tighter text-neutral-500 mb-1">开局圣手</h1>
            <p className="text-neutral-600 text-xs mt-1 tracking-[0.3em] font-bold opacity-60">GAME STARTER KIT</p>
          </div>

          <p className="text-neutral-600 text-lg font-medium tracking-widest mb-4">请放置手指</p>
          
          <div className="px-4 py-2 bg-neutral-800 rounded-full text-neutral-400 text-sm flex items-center gap-2">
             {mode === MODES.PICKER && <><MousePointer2 size={16}/> 先手模式</>}
             {mode === MODES.TEAM && <><Users size={16}/> 分组模式</>}
             {mode === MODES.ORDER && <><Shuffle size={16}/> 顺序模式</>}
          </div>
        </div>
      )}

      {/* Result Instructions */}
      {gameState === 'result' && (
        <div className="absolute bottom-20 left-0 right-0 text-center pointer-events-none z-20 animate-bounce">
            <p className="text-white/50 text-sm font-medium tracking-widest uppercase">
                点击屏幕重置
            </p>
        </div>
      )}

      {/* Menu Button */}
      <div className="absolute top-4 right-4 z-50">
        <button 
            onClick={() => setShowMenu(!showMenu)}
            className="w-12 h-12 bg-neutral-800/80 backdrop-blur-md rounded-full flex items-center justify-center text-white shadow-lg border border-neutral-700 active:scale-90 transition-transform"
        >
            {showMenu ? <X size={24}/> : <Settings size={24} />}
        </button>
      </div>

      {/* Settings Menu */}
      {showMenu && (
        <div className="absolute top-20 right-4 z-50 w-64 bg-neutral-800/95 backdrop-blur-xl rounded-2xl border border-neutral-700 p-4 shadow-2xl animate-in slide-in-from-top-5 fade-in duration-200">
            <h3 className="text-neutral-400 text-xs font-bold uppercase tracking-wider mb-3">切换模式</h3>
            <div className="space-y-2">
                {[
                    { m: MODES.PICKER, icon: MousePointer2, label: '先手模式', sub: '选出一人' },
                    { m: MODES.TEAM, icon: Users, label: '分组模式', sub: '红蓝对抗' },
                    { m: MODES.ORDER, icon: Shuffle, label: '顺序模式', sub: '1, 2, 3...' }
                ].map((opt) => (
                    <button 
                        key={opt.m}
                        onClick={() => { setMode(opt.m); setShowMenu(false); resetGame(); }}
                        className={`w-full flex items-center p-3 rounded-xl transition-colors ${mode === opt.m ? 'bg-indigo-600 text-white' : 'bg-neutral-700/50 text-neutral-300 hover:bg-neutral-700'}`}
                    >
                        <opt.icon size={20} className="mr-3" />
                        <div className="text-left">
                            <div className="font-bold text-sm">{opt.label}</div>
                            <div className="text-xs opacity-70">{opt.sub}</div>
                        </div>
                    </button>
                ))}
            </div>
             <div className="mt-4 pt-4 border-t border-neutral-700 text-center">
                <p className="text-xs text-neutral-500 flex items-center justify-center">
                    <Info size={12} className="mr-1"/> 结果出来后点击屏幕重置
                </p>
            </div>
        </div>
      )}
    </div>
  );
}