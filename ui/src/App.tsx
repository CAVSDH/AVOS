import { useState } from 'react';
import Patchbay from './components/Patchbay/Patchbay';
import Mixer, { ViewTabs, type View } from './components/Mixer/Mixer';
import './App.css';

function App() {
  //which screen is showing: the new Mixer, or the old Patchbay
const [view, setView] = useState<View>('mixer');

  return (
    <div className="app">
      {view === 'mixer' ? (
        <Mixer onViewChange={setView} />
      ) : (
        <div className="mx-patchbay-view">
          <div className="mx-patchbay-bar">
            <ViewTabs view="patchbay" onViewChange={setView} />
          </div>
          <div className="mx-patchbay-body">
            <Patchbay />
        </div>
      </div>
    )}
  </div>
  );
}

export default App;