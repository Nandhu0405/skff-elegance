import React from 'react';
import { Truck, Clock, ExternalLink, AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { getOrderStatusBadgeClass } from '../utils/orderMapper';

function isSafeHttpUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString();
}

function formatDateOnly(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString();
}

export default function OrderTrackingPanel({ trackingData, loading, error, onRefresh }) {
  if (loading) {
    return (
      <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-4 flex items-center gap-2 text-xs text-[#555A6E]">
        <Loader2 className="w-4 h-4 animate-spin text-[#D92550]" />
        <span>Loading order tracking & status history...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-rose-800">
        <div className="flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="text-rose-700 font-bold underline shrink-0"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  if (!trackingData) return null;

  const tr = trackingData.tracking || {};
  const history = Array.isArray(trackingData.statusHistory) ? trackingData.statusHistory : [];
  const hasSafeTrackingUrl = isSafeHttpUrl(tr.trackingUrl);

  return (
    <div className="bg-[#FAF7F5] border border-gray-200 rounded-2xl p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-2.5">
        <div className="flex items-center gap-2 font-bold text-[#1F2421]">
          <Truck className="w-4 h-4 text-[#D92550]" />
          <span>Shipment & Status Tracking</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${getOrderStatusBadgeClass(trackingData.status)}`}>
            {trackingData.status}
          </span>
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="text-[11px] font-bold text-[#555A6E] hover:text-[#D92550] inline-flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" /> Refresh
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 bg-white p-3 rounded-xl border border-gray-200">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] block">Carrier</span>
          <span className="font-semibold text-[#1F2421]">{tr.carrier || 'Not assigned yet'}</span>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] block">Tracking Number</span>
          <span className="font-mono font-semibold text-[#1F2421]">{tr.trackingNumber || 'Pending'}</span>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] block">Est. Delivery</span>
          <span className="font-semibold text-[#1F2421]">{formatDateOnly(tr.estimatedDeliveryDate)}</span>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] block">Shipped At</span>
          <span className="text-[#4E5466]">{formatDateTime(tr.shippedAt)}</span>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] block">Delivered At</span>
          <span className="text-[#4E5466]">{formatDateTime(tr.deliveredAt)}</span>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] block">Courier Link</span>
          {hasSafeTrackingUrl ? (
            <a
              href={tr.trackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#D92550] font-bold inline-flex items-center gap-1 hover:underline"
            >
              Open Tracking <ExternalLink className="w-3 h-3" />
            </a>
          ) : (
            <span className="text-[#8A90A3]">No link provided</span>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A90A3] flex items-center gap-1">
          <Clock className="w-3 h-3" /> Status History ({history.length})
        </span>
        {history.length > 0 ? (
          <div className="space-y-2">
            {history.map((entry, idx) => (
              <div
                key={idx}
                className="bg-white border border-gray-200 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${getOrderStatusBadgeClass(entry.status)}`}>
                    {entry.status}
                  </span>
                  <span className="text-[#2D3142] font-medium">
                    {entry.note || `Status updated to ${entry.status}`}
                  </span>
                </div>
                <span className="text-[10px] text-[#8A90A3]">
                  {entry.changedByName} ({entry.changedByRole || 'SYSTEM'}) • {formatDateTime(entry.changedAt)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-[#8A90A3]">No status transitions logged yet.</p>
        )}
      </div>
    </div>
  );
}
