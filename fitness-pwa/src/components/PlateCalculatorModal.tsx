import { useState } from 'react';
import { calculateBarbellPlates } from '../domain/fitness';
import { ModalDialog } from './ModalDialog';
import { Calculator, X, AlertTriangle } from 'lucide-react';

export function PlateCalculatorModal({ weight, onClose }: { weight: number; onClose: () => void }) {
  const [barWeight, setBarWeight] = useState(20);
  const result = calculateBarbellPlates(weight, barWeight);

  return (
    <ModalDialog
      isOpen={true}
      onClose={onClose}
      ariaLabelledBy="plate-calc-dialog-title"
      maxWidth="360px"
      padding="20px"
    >
      <div>
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div className="modal-icon-badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary-color)', border: '1px solid var(--primary-border)' }}>
              <Calculator size={18} />
            </div>
            <div>
              <h3 id="plate-calc-dialog-title" className="modal-title">
                杠铃片速算器
              </h3>
              <span className="modal-subtitle">自动计算单侧标准配重片</span>
            </div>
          </div>
          <button type="button" aria-label="关闭杠铃片速算器" onClick={onClose} className="modal-close-btn">
            <X size={17} />
          </button>
        </div>

        <div className="card-subtle" style={{ marginBottom: '14px', textAlign: 'center', padding: '14px' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>目标总重</div>
          <div className="num" style={{ fontSize: '2.125rem', fontWeight: 800, color: 'var(--primary-color)', lineHeight: 1.15, marginTop: '2px' }}>
            {weight} <span style={{ fontSize: '0.9375rem', fontWeight: 650 }}>kg</span>
          </div>
        </div>

        <div style={{ marginBottom: '16px' }}>
          <div className="field-label">杠铃杆自重</div>
          <div className="segmented">
            {[
              { label: '标准奥杆 20kg', val: 20 },
              { label: '短杆 / 女杆 15kg', val: 15 }
            ].map(bar => (
              <button
                key={bar.val}
                type="button"
                aria-pressed={barWeight === bar.val}
                onClick={() => setBarWeight(bar.val)}
                className="segmented-btn"
                style={{ fontSize: '0.75rem', minBlockSize: '34px', padding: '6px 8px' }}
              >
                {bar.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ marginBottom: '18px' }}>
          <div style={{ fontSize: '0.8125rem', fontWeight: 700, marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}>
            <span>单侧需要挂片</span>
            <span className="num" style={{ color: 'var(--primary-color)' }}>
              {result.perSideWeight} kg
            </span>
          </div>

          {result.plates.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
              {result.plates.map(p => (
                <div
                  key={p.weight}
                  className="card-subtle num"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '9px 12px',
                    fontSize: '0.8125rem'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span
                      style={{
                        width: '10px',
                        height: '10px',
                        borderRadius: '50%',
                        backgroundColor:
                          p.weight >= 20
                            ? 'var(--primary-color)'
                            : p.weight >= 10
                              ? 'var(--success-color)'
                              : p.weight >= 5
                                ? 'var(--amber-color)'
                                : 'var(--danger-color)'
                      }}
                    />
                    <span>
                      <strong>{p.weight} kg</strong> 片
                    </span>
                  </div>
                  <span style={{ fontWeight: 700 }}>
                    单侧 {p.count} 片 <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>(共{p.count * 2})</span>
                  </span>
                </div>
              ))}
              {result.remainder > 0 && (
                <div style={{ fontSize: '0.75rem', color: 'var(--danger-color)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <AlertTriangle size={13} />
                  <span>单侧仍余 {result.remainder}kg 无法被常规杠铃片整除</span>
                </div>
              )}
            </div>
          ) : (
            <div className="card-subtle" style={{ textAlign: 'center', padding: '16px', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
              {weight <= barWeight ? '总重小于或等于杠铃杆本身，无需加片。' : '无需挂片'}
            </div>
          )}
        </div>

        <button type="button" onClick={onClose} className="btn btn-primary" style={{ width: '100%' }}>
          知道了
        </button>
      </div>
    </ModalDialog>
  );
}
