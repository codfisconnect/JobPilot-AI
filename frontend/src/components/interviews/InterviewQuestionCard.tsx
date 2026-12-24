import React from 'react';
import { Card } from '../common/Card';
import { Badge } from '../common/Badge';
import { HelpCircle, Lightbulb, BookOpen } from 'lucide-react';

interface InterviewQuestionCardProps {
  question: {
    id: string;
    type: string;
    difficulty: string;
    question: string;
    context?: string | null;
    suggestedAnswerGuide?: string | null;
    sourceSkill?: string | null;
    displayOrder: number;
    answers?: any[];
  };
  isActive?: boolean;
  onSelect?: () => void;
}

export const InterviewQuestionCard: React.FC<InterviewQuestionCardProps> = ({
  question,
  isActive = false,
  onSelect
}) => {
  const isAnswered = question.answers && question.answers.length > 0;
  const latestAnswer = isAnswered ? question.answers![0] : null;
  const hasEvaluation = latestAnswer && latestAnswer.evaluation;

  const getDifficultyColor = (diff: string) => {
    switch (diff) {
      case 'EASY': return 'emerald';
      case 'MEDIUM': return 'amber';
      case 'HARD': return 'rose';
      default: return 'blue';
    }
  };

  const getTypeBadge = (type: string) => {
    switch (type) {
      case 'TECHNICAL': return 'indigo';
      case 'BEHAVIORAL': return 'indigo';
      case 'RESUME_BASED': return 'emerald';
      case 'SKILL_GAP': return 'amber';
      default: return 'blue';
    }
  };

  return (
    <Card
      className={`interview-question-card ${isActive ? 'active' : ''}`}
      style={{
        background: isActive ? '#eef2ff' : 'rgba(30, 41, 59, 0.6)',
        border: isActive ? '1px solid #eef2ff' : '1px solid rgba(23, 23, 23, 0.04)',
        borderRadius: '12px',
        padding: '18px',
        marginBottom: '14px',
        cursor: onSelect ? 'pointer' : 'default',
        transition: 'all 0.2s ease'
      }}
      onClick={onSelect}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            background: '#efefec',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.75rem',
            fontWeight: 700,
            color: '#171717'
          }}>
            {question.displayOrder}
          </span>
          <Badge variant={getTypeBadge(question.type)} size="sm">
            {question.type.replace('_', ' ')}
          </Badge>
          <Badge variant={getDifficultyColor(question.difficulty)} size="sm">
            {question.difficulty}
          </Badge>
          {question.sourceSkill && (
            <span style={{ fontSize: '0.75rem', color: '#737373', background: 'rgba(23, 23, 23, 0.04)', padding: '2px 6px', borderRadius: '4px' }}>
              Skill: {question.sourceSkill}
            </span>
          )}
        </div>

        {isAnswered && (
          <Badge variant="emerald" size="sm">
            {hasEvaluation ? `Score: ${latestAnswer.evaluation.overallScore}/100` : 'Answered'}
          </Badge>
        )}
      </div>

      <h4 style={{ fontSize: '1rem', fontWeight: 600, color: '#44403c', margin: '0 0 8px 0', lineHeight: 1.4 }}>
        {question.question}
      </h4>

      {question.context && (
        <div style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '6px',
          background: '#f7f7f5',
          padding: '8px 12px',
          borderRadius: '6px',
          fontSize: '0.8rem',
          color: '#737373',
          marginTop: '8px'
        }}>
          <HelpCircle size={14} style={{ marginTop: '2px', flexShrink: 0, color: '#4f46e5' }} />
          <span>{question.context}</span>
        </div>
      )}
    </Card>
  );
};
