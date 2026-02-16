import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Settings, Users, MousePointer2, Shuffle, Info, X, Dices, Users2, Flag } from 'lucide-react';

// Color palette for fingers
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

// Expanded Colors for Teams
const TEAM_COLORS = [
  '#FF4444', // Red
  '#4488FF', // Blue
  '#44FF44', // Green
  '#FFFF44', // Yellow
  '#FF00CC', // Pink
  '#00FFFF', // Cyan
  '#FF8800', // Orange
  '#AA00FF', // Purple
];

const MODES = {
  PICKER: 'picker', // Select one winner
  TEAM: 'team',     // Split into teams
  ORDER: 'order'    // Assign numbers 1, 2, 3...
};

const TEAM_MODES = {
  COUNT: 'count', // Split into N teams (e.g., 2 teams)
  SIZE: 'size'    // Split by group size (e.g., groups of 2)
};

export default function App() {
  const [mode, setMode] = useState(MODES.PICKER);
  
  // Team Mode Configuration
  const [teamSplitMode, setTeamSplitMode] = useState(TEAM_MODES.COUNT); // 'count' or 'size'
  const [teamConfigValue, setTeamConfigValue] = useState(2); // Value for the slider/buttons (2, 3, 4...)

  const [gameState, setGameState] = useState('idle'); // idle, waiting, result
  const [touches, setTouches] = useState({});
  const [finalResult, setFinalResult] = useState(null); 
  const [showMenu, setShowMenu] = useState(false);
  
  const touchesRef = useRef({});
  const timerRef = useRef(null);
  const cooldownRef = useRef(false); 

  // --- Core Game Logic ---

  const triggerResult = useCallback(() => {
    const currentTouches = { ...touchesRef.current };
    const currentTouchIds = Object.keys(currentTouches);
    const playerCount = currentTouchIds.length;
    
    if (playerCount < 1) {
        setGameState('idle');
        return;
    }

    if (navigator.vibrate) navigator.vibrate([100, 50, 100]);

    const resultSnapshot = [];
    
    // Logic based on mode
    if (mode === MODES.PICKER) {
      const winnerId = currentTouchIds[Math.floor(Math.random() * playerCount)];
      currentTouchIds.forEach(id => {
        const touch = currentTouches[id];
        resultSnapshot.push({
          ...touch,
          isWinner: id === winnerId,
          displayColor: id === winnerId ? '#00FF00' : '#444444', 
          content: id === winnerId ? "👑" : null,
          scale: id === winnerId ? 1.5 : 0.8,
          opacity: id === winnerId ? 1 : 0.4
        });
      });
    } 
    else if (mode === MODES.TEAM) {
      // Determine number of teams based on split mode
      let numTeams = 2;
      
      if (teamSplitMode === TEAM_MODES.COUNT) {
          // Fixed number of teams (e.g., 2 teams)
          numTeams = teamConfigValue;
      } else {
          // Fixed size per team (e.g., groups of 2)
          numTeams = Math.ceil(playerCount / teamConfigValue);
          if (numTeams < 2) numTeams = 2; 
      }

      const shuffledIds = [...currentTouchIds].sort(() => 0.5 - Math.random());
      
      shuffledIds.forEach((id, index) => {
        const teamIndex = index % numTeams; 
        
        // Generate Label (A, B, C...)
        const label = String.fromCharCode(65 + teamIndex);
        
        const touch = currentTouches[id];
        resultSnapshot.push({
            ...touch,
            team: teamIndex,
            displayColor: TEAM_COLORS[teamIndex % TEAM_COLORS.length],
            content: label,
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
    
    cooldownRef.current = true;
    setTimeout(() => {
        cooldownRef.current = false;
    }, 1000);

  }, [mode, teamSplitMode, teamConfigValue]);

  const resetGame = useCallback(() => {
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


  // --- Input Handling ---

  const handleStart = useCallback((id, x, y) => {
    if (gameState === 'result') {
        if (!cooldownRef.current) resetGame();
        return;
    }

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
    startWaitingTimer();
  }, [gameState, startWaitingTimer, resetGame]);

  const handleMove = useCallback((id, x, y) => {
    if (gameState === 'result') return;
    if (touchesRef.current[id]) {
        touchesRef.current[id] = { ...touchesRef.current[id], x, y };
        touchesRef.current = { ...touchesRef.current }; 
        setTouches(touchesRef.current);
    }
  }, [gameState]);

  const handleEnd = useCallback((id) => {
    if (gameState === 'result') return; 

    const newTouches = { ...touchesRef.current };
    delete newTouches[id];
    touchesRef.current = newTouches;
    setTouches(newTouches);

    const count = Object.keys(newTouches).length;
    if (count === 0) {
        if (timerRef.current) clearTimeout(timerRef.current);
        setGameState('idle');
    } else {
        startWaitingTimer();
    }
  }, [gameState, startWaitingTimer]);


  // --- Event Listeners ---

  useEffect(() => {
    const el = document.getElementById('interaction-layer');
    if (!el) return;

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

    const onMouseDown = (e) => handleStart('mouse', e.clientX, e.clientY);
    const onMouseMove = (e) => { if (e.buttons === 1) handleMove('mouse', e.clientX, e.clientY); };
    const onMouseUp = (e) => handleEnd('mouse');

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


  // --- Rendering ---

  const renderCircles = () => {
    const dataToRender = gameState === 'result' ? finalResult : Object.values(touches);
    if (!dataToRender) return null;

    return dataToRender.map((item) => {
      const isResult = gameState === 'result';
      const displayColor = isResult ? item.displayColor : item.color;
      const content = isResult ? item.content : null;
      const scale = isResult ? item.scale : (gameState === 'waiting' ? 1.2 : 1);
      const opacity = isResult ? item.opacity : 1;
      
      return (
        <div
          key={item.id}
          className={`absolute rounded-full flex items-center justify-center text-white font-bold pointer-events-none transition-all duration-500 ease-out`}
          style={{
            left: item.x, top: item.y,
            width: '100px', height: '100px',
            backgroundColor: displayColor,
            transform: `translate(-50%, -50%) scale(${scale})`,
            opacity: opacity,
            boxShadow: `0 0 25px ${displayColor}, inset 0 0 15px rgba(0,0,0,0.2)`,
            zIndex: isResult && item.isWinner ? 20 : 10
          }}
        >
          {gameState === 'waiting' && !isResult && (
             <svg className="absolute w-full h-full rotate-[-90deg]">
               <circle cx="50" cy="50" r="46" fill="none" stroke="white" strokeWidth="4"
                 strokeDasharray="289" strokeDashoffset="0"
                 className="animate-[dash_2.5s_linear_forwards]"
               />
             </svg>
          )}
          <span className="text-4xl drop-shadow-md z-10 animate-in zoom-in duration-300">
            {content}
          </span>
        </div>
      );
    });
  };
  
  // Helper to get status text for main screen
  // Now returns a "Mode Name · Rule" format as requested
  const getStatusText = () => {
      if (mode === MODES.PICKER) return <><MousePointer2 size={16}/> 先手模式 · 选出一人</>;
      if (mode === MODES.ORDER) return <><Shuffle size={16}/> 顺序模式 · 1, 2, 3...</>;
      if (mode === MODES.TEAM) {
          if (teamSplitMode === TEAM_MODES.COUNT) {
              return <><Flag size={16}/> 分组模式 · 分{teamConfigValue}组</>;
          } else {
              return <><Users2 size={16}/> 分组模式 · 每组{teamConfigValue}人</>;
          }
      }
  };

  return (
    <div className="relative w-full h-screen bg-neutral-900 overflow-hidden select-none touch-none">
        <style>{`@keyframes dash { from { stroke-dashoffset: 289; } to { stroke-dashoffset: 0; } }`}</style>

      {/* Main Touch Layer */}
      <div id="interaction-layer" className="absolute inset-0 z-10 cursor-pointer" onContextMenu={(e) => e.preventDefault()}>
        {renderCircles()}
      </div>

      {/* Background Hints */}
      {gameState === 'idle' && Object.keys(touches).length === 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-0 opacity-40">
          <div className="mb-8 flex flex-col items-center animate-pulse">
            <Dices size={64} className="text-neutral-500 mb-4" />
            <h1 className="text-5xl font-black tracking-tighter text-neutral-500 mb-1">开局圣手</h1>
            <p className="text-neutral-600 text-xs mt-1 tracking-[0.3em] font-bold opacity-60">GAME STARTER KIT</p>
          </div>
          <p className="text-neutral-600 text-lg font-medium tracking-widest mb-4">请放置手指</p>
          
          {/* Main Status Pill (Updated with fuller context) */}
          <div className="px-5 py-2.5 bg-neutral-800 rounded-full text-neutral-400 text-sm font-bold flex items-center gap-3 border border-neutral-700 shadow-xl">
             {getStatusText()}
          </div>
        </div>
      )}

      {/* Result Instructions */}
      {gameState === 'result' && (
        <div className="absolute bottom-20 left-0 right-0 text-center pointer-events-none z-20 animate-bounce">
            <p className="text-white/50 text-sm font-medium tracking-widest uppercase">点击屏幕重置</p>
        </div>
      )}

      {/* Settings Button */}
      <div className="absolute top-4 right-4 z-50">
        <button onClick={() => setShowMenu(!showMenu)}
            className="w-12 h-12 bg-neutral-800/80 backdrop-blur-md rounded-full flex items-center justify-center text-white shadow-lg border border-neutral-700 active:scale-90 transition-transform">
            {showMenu ? <X size={24}/> : <Settings size={24} />}
        </button>
      </div>

      {/* Settings Menu */}
      {showMenu && (
        <div className="absolute top-20 right-4 z-50 w-64 bg-neutral-800/95 backdrop-blur-xl rounded-2xl border border-neutral-700 p-4 shadow-2xl animate-in slide-in-from-top-5 fade-in duration-200">
            <h3 className="text-neutral-400 text-xs font-bold uppercase tracking-wider mb-3">切换模式</h3>
            <div className="space-y-3">
                
                {/* Mode: Picker */}
                <button onClick={() => { setMode(MODES.PICKER); setShowMenu(false); resetGame(); }}
                    className={`w-full flex items-center p-3 rounded-xl transition-colors ${mode === MODES.PICKER ? 'bg-indigo-600 text-white' : 'bg-neutral-700/50 text-neutral-300'}`}>
                    <MousePointer2 size={20} className="mr-3" />
                    <div className="text-left">
                        <div className="font-bold text-sm">先手模式</div>
                        <div className="text-xs opacity-70">选出一人</div>
                    </div>
                </button>

                {/* Mode: Team */}
                <div className={`rounded-xl transition-colors border ${mode === MODES.TEAM ? 'bg-indigo-600/10 border-indigo-500/50' : 'bg-neutral-700/50 border-transparent'}`}>
                    <button onClick={() => { setMode(MODES.TEAM); resetGame(); }}
                        className={`w-full flex items-center p-3 rounded-t-xl text-left ${mode === MODES.TEAM ? 'text-indigo-200' : 'text-neutral-300'}`}>
                        <Users size={20} className="mr-3" />
                        <div>
                            <div className="font-bold text-sm">分组模式</div>
                            <div className="text-xs opacity-70">多人分组</div>
                        </div>
                    </button>
                    
                    {/* Collapsed Team Settings (Toggle Switch + Numbers) */}
                    {mode === MODES.TEAM && (
                        <div className="px-3 pb-3 animate-in fade-in slide-in-from-top-2">
                            
                            {/* Toggle Switch */}
                            <div className="flex bg-neutral-800 rounded-lg p-1 mb-3 border border-neutral-700">
                                <button 
                                    onClick={(e) => { e.stopPropagation(); setTeamSplitMode(TEAM_MODES.COUNT); setTeamConfigValue(2); resetGame(); }}
                                    className={`flex-1 py-1.5 text-xs font-bold rounded flex items-center justify-center gap-1 transition-all ${
                                        teamSplitMode === TEAM_MODES.COUNT ? 'bg-neutral-600 text-white shadow' : 'text-neutral-400'
                                    }`}
                                >
                                    <Flag size={12}/> 按队数
                                </button>
                                <button 
                                    onClick={(e) => { e.stopPropagation(); setTeamSplitMode(TEAM_MODES.SIZE); setTeamConfigValue(2); resetGame(); }}
                                    className={`flex-1 py-1.5 text-xs font-bold rounded flex items-center justify-center gap-1 transition-all ${
                                        teamSplitMode === TEAM_MODES.SIZE ? 'bg-neutral-600 text-white shadow' : 'text-neutral-400'
                                    }`}
                                >
                                    <Users2 size={12}/> 按人数
                                </button>
                            </div>

                            {/* Value Selector (Context-aware based on Toggle) */}
                            <div className="flex gap-2">
                                {[2, 3, 4, 5].map(val => (
                                    <button 
                                        key={val}
                                        onClick={(e) => { e.stopPropagation(); setTeamConfigValue(val); resetGame(); }}
                                        className={`flex-1 py-2 text-xs font-bold rounded-lg border transition-all ${
                                            teamConfigValue === val 
                                            ? 'bg-indigo-500 text-white border-indigo-400 shadow-md' 
                                            : 'bg-neutral-800 text-neutral-400 border-neutral-700 hover:bg-neutral-700'
                                        }`}
                                    >
                                        {val}{teamSplitMode === TEAM_MODES.COUNT ? '组' : '人'}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Mode: Order */}
                <button onClick={() => { setMode(MODES.ORDER); setShowMenu(false); resetGame(); }}
                    className={`w-full flex items-center p-3 rounded-xl transition-colors ${mode === MODES.ORDER ? 'bg-indigo-600 text-white' : 'bg-neutral-700/50 text-neutral-300'}`}>
                    <Shuffle size={20} className="mr-3" />
                    <div className="text-left">
                        <div className="font-bold text-sm">顺序模式</div>
                        <div className="text-xs opacity-70">1, 2, 3...</div>
                    </div>
                </button>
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