import { useState, useEffect } from 'react';
import { sendSetParam, onAudioApps } from '../../lib/engineSocket';
import './controlpanel.css';

interface SliderControlProps {
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  node: string;
  param: string;
  formatValue?: (v: number) => string;
}

function SliderControl({ label, min, max, step, defaultValue, node, param, formatValue }: SliderControlProps) {
  const [value, setValue] = useState(defaultValue);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = parseFloat(e.target.value);
    setValue(v);
    sendSetParam(node, param, v);
  };

  return (
    <div className="control-row">
      <label className="control-label">{label}</label>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={handleChange}
        className="control-slider"
      />
      <span className="control-value">{formatValue ? formatValue(value) : value.toFixed(2)}</span>
    </div>
  );
}

export default function ControlPanel() {

  const [apps, setApps] = useState<{ id: string; name: string; active: boolean }[]>([]);

  useEffect(() => {
    const stopApps = onAudioApps((msg) => setApps(msg.apps ?? []));
    return () => {
      stopApps();
    };
  }, []);

  const percent = (v: number) => `${Math.round(v * 100)}%`;

  return (
    <div className="control-panel">
      <div className="control-section">
        <h3 className="control-section-title">Gain</h3>
        <SliderControl
          label="Level"
          min={0}
          max={5} //replace with 2 if want 200% (can boost along with turn down)
          step={0.01}
          defaultValue={1.0}
          node="gain-1"
          param="gain"
          formatValue={(v) => `${Math.round(v * 100)}%`}
        />
      </div>

      <div className="control-section">
        <h3 className="control-section-title">Panner</h3>
        <SliderControl
          label="Pan"
          min={-1}
          max={1}
          step={0.01}
          defaultValue={0.0}
          node="panner-1"
          param="pan"
          formatValue={(v) => (v < 0 ? `L${Math.abs(v).toFixed(2)}` : v > 0 ? `R${v.toFixed(2)}` : 'C')}
        />
      </div>

      <div className="control-section">
        <h3 className="control-section-title">Gate</h3>
        <SliderControl
          label="Threshold"
          min={-60}
          max={0}
          step={1}
          defaultValue={-40}
          node="gate-1"
          param="threshold"
          formatValue={(v) => `${v.toFixed(0)} dB`}
        />
      </div>

      <div className="control-section">
        <h3 className="control-section-title">Compressor</h3>
        <SliderControl
          label="Threshold"
          min={-60}
          max={0}
          step={1}
          defaultValue={-20}
          node="compressor-1"
          param="threshold"
          formatValue={(v) => `${v.toFixed(0)} dB`}
        />
        <SliderControl
          label="Ratio"
          min={1}
          max={20}
          step={0.5}
          defaultValue={4}
          node="compressor-1"
          param="ratio"
          formatValue={(v) => `${v.toFixed(1)}:1`}
        />
      </div>
      <div className="control-section">
        <h3 className="control-section-title">Levels</h3>

        <SliderControl label="Master Volume" min={0} max={1} step={0.1} defaultValue={1}
        node="master" param="volume" formatValue={percent} />
        
        <SliderControl label="System Sounds" min={0} max={1} step={0.1} defaultValue={1}
        node="app:system" param="volume" formatValue={percent} />

        {apps.map((app) => (
          <SliderControl key ={app.id} label={app.name} min={0} max={1} step={0.01} defaultValue={1}
            node={app.id} param="volume" formatValue={percent} />
        ))}
    </div>
  </div>
  );

}