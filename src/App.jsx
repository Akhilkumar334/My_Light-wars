import React from 'react';
import { GameProvider, useGame } from './context/GameContext.jsx';
import HomeScreen from './components/HomeScreen.jsx';
import LobbyScreen from './components/LobbyScreen.jsx';
import CameraPermissionScreen from './components/CameraPermissionScreen.jsx';
import GameplayScreen from './components/GameplayScreen.jsx';

function ScreenRouter() {
  const { screen } = useGame();

  switch (screen) {
    case 'lobby':
      return <LobbyScreen />;
    case 'camera':
      return <CameraPermissionScreen />;
    case 'gameplay':
      return <GameplayScreen />;
    case 'home':
    default:
      return <HomeScreen />;
  }
}

export default function App() {
  return (
    <GameProvider>
      <ScreenRouter />
    </GameProvider>
  );
}
