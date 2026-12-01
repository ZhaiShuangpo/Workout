import React from 'react';
import type { AiWorkoutAnalysis } from '../domain/aiCoach';
import { Loader2, Sparkles, Dumbbell, Bone, Utensils, Compass } from 'lucide-react';

export function AiAnalysisLoadingCard() {
  return (
    <div
      style={{
        background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.09), rgba(16, 185, 129, 0.09))',
        border: '1px solid rgba(37, 99, 235, 0.3)',
        borderRadius: '14px',
        padding: '18px 14px',
        textAlign: 'center',
        marginBottom: '18px'
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          color: 'var(--primary-color)',
          fontWeight: 'bold',
          fontSize: '14px',
          marginBottom: '8px'
        }}
      >
        <Loader2 size={18} className="spin-icon" />
        <span>AI 专家团正在联合复盘本次训练...</span>
      </div>
      <div style={{ fontSize: '12px', opacity: 0.72, lineHeight: 1.6 }}>
        资深体能教练 · 人体结构学专家 · 注册运动营养师
        <br />
        正在对比您的历史负荷、动作结构平衡与身体指标，请稍候...
      </div>
    </div>
  );
}

export function AiAnalysisReportCard({
  analysis,
  compact = false
}: {
  analysis: AiWorkoutAnalysis;
  compact?: boolean;
}) {
  return (
    <div
      style={{
        textAlign: 'left',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        marginBottom: compact ? '0' : '18px'
      }}
    >
      {/* 顶部总评定调 */}
      <div
        style={{
          background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.12), rgba(16, 185, 129, 0.12))',
          border: '1px solid rgba(37, 99, 235, 0.3)',
          borderRadius: '12px',
          padding: '12px'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 'bold', color: 'var(--primary-color)' }}>
            <Sparkles size={14} /> AI 专家团深度复盘
          </span>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 'bold',
              padding: '2px 8px',
              borderRadius: '10px',
              backgroundColor: 'var(--primary-color)',
              color: '#fff'
            }}
          >
            {analysis.loadScore}
          </span>
        </div>
        <div style={{ fontSize: '13px', fontWeight: 'bold', lineHeight: 1.45 }}>
          {analysis.headline}
        </div>
      </div>

      {/* 1. 健身教练视角 */}
      <ExpertSection
        icon={<Dumbbell size={14} color="#3b82f6" />}
        title="资深健身教练 · 负荷与进阶评估"
        accentColor="#3b82f6"
        items={analysis.coachReview}
      />

      {/* 2. 人体结构学专家视角 */}
      <ExpertSection
        icon={<Bone size={14} color="#f59e0b" />}
        title="人体结构学专家 · 肌群张力与关节养护"
        accentColor="#f59e0b"
        items={analysis.biomechanics}
      />

      {/* 3. 注册运动营养师视角 */}
      <div
        style={{
          backgroundColor: 'var(--bg-color)',
          border: '1px solid var(--border-color)',
          borderRadius: '10px',
          padding: '10px 12px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 'bold', color: '#10b981', marginBottom: '6px' }}>
          <Utensils size={14} color="#10b981" />
          <span>注册运动营养师 · 补充与饮食指导</span>
        </div>
        <div style={{ fontSize: '12px', lineHeight: 1.55, opacity: 0.9, display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <div>
            <strong>⚡ 练后黄金窗口：</strong>
            {analysis.nutrition.postWorkout}
          </div>
          <div>
            <strong>🥗 全天营养微调：</strong>
            {analysis.nutrition.dailyMacroTip}
          </div>
        </div>
      </div>

      {/* 4. 下次训练推进建议 */}
      <ExpertSection
        icon={<Compass size={14} color="#8b5cf6" />}
        title="下次训练与周期推进建议"
        accentColor="#8b5cf6"
        items={analysis.nextPlanAdvice}
      />
    </div>
  );
}

function ExpertSection({
  icon,
  title,
  accentColor,
  items
}: {
  icon: React.ReactNode;
  title: string;
  accentColor: string;
  items: string[];
}) {
  return (
    <div
      style={{
        backgroundColor: 'var(--bg-color)',
        border: '1px solid var(--border-color)',
        borderRadius: '10px',
        padding: '10px 12px'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 'bold', color: accentColor, marginBottom: '6px' }}>
        {icon}
        <span>{title}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '12px', lineHeight: 1.55, opacity: 0.9 }}>
        {items.map((item, idx) => (
          <div key={idx}>• {item}</div>
        ))}
      </div>
    </div>
  );
}
