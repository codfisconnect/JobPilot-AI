import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MapPin, Crosshair, Loader2, AlertCircle } from 'lucide-react';
import './LocationInput.css';

export interface LocationSuggestion {
  displayName: string;
  city?: string;
  state?: string;
  country?: string;
}

interface LocationInputProps {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  autoComplete?: string;
}

// In-memory cache for autocomplete queries to avoid repeated requests
const queryCache = new Map<string, LocationSuggestion[]>();

export const LocationInput: React.FC<LocationInputProps> = ({
  id = 'location-input',
  name = 'location',
  value,
  onChange,
  placeholder = 'e.g. Bangalore, Karnataka, India',
  required = false,
  disabled = false,
  className = '',
  inputClassName = '',
  autoComplete = 'off'
}) => {
  const [query, setQuery] = useState(value);
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isDetecting, setIsDetecting] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [detectError, setDetectError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync internal query with incoming prop value if it changes externally
  useEffect(() => {
    setQuery(value || '');
  }, [value]);

  // Handle outside clicks to close dropdown
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, []);

  // Fetch suggestions from Photon API with debounce, AbortController, and caching
  const fetchSuggestions = useCallback(async (searchQuery: string) => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setIsOpen(false);
      return;
    }

    const cacheKey = trimmed.toLowerCase();
    if (queryCache.has(cacheKey)) {
      setSuggestions(queryCache.get(cacheKey)!);
      setIsOpen(true);
      return;
    }

    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
    }
    const abortController = new AbortController();
    activeAbortRef.current = abortController;

    try {
      setIsLoading(true);
      const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&limit=5&lang=en`;
      const res = await fetch(url, { signal: abortController.signal });
      if (!res.ok) {
        throw new Error(`Photon responded with status ${res.status}`);
      }
      const data = await res.json();
      const features = data?.features || [];

      const parsed: LocationSuggestion[] = features.map((f: any) => {
        const p = f.properties || {};
        const city = p.city || p.name || p.town || p.district;
        const state = p.state;
        const country = p.country;

        const parts = [city, state, country].filter(Boolean);
        const displayName = parts.join(', ');

        return {
          displayName,
          city,
          state,
          country
        };
      }).filter((s: LocationSuggestion) => Boolean(s.displayName));

      // Deduplicate results
      const unique = Array.from(new Map(parsed.map(s => [s.displayName, s])).values());

      queryCache.set(cacheKey, unique);
      setSuggestions(unique);
      setIsOpen(unique.length > 0);
      setHighlightedIndex(-1);
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        // Fallback gracefully without breaking UI; allow user manual entry
        setSuggestions([]);
        setIsOpen(false);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setQuery(val);
    onChange(val);
    setDetectError(null);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    if (val.trim().length >= 2) {
      debounceTimerRef.current = setTimeout(() => {
        fetchSuggestions(val);
      }, 350);
    } else {
      setSuggestions([]);
      setIsOpen(false);
    }
  };

  const handleSelectSuggestion = (s: LocationSuggestion) => {
    setQuery(s.displayName);
    onChange(s.displayName);
    setIsOpen(false);
    setSuggestions([]);
    setHighlightedIndex(-1);
  };

  // Keyboard Navigation: Up, Down, Enter, Escape
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || suggestions.length === 0) {
      if (e.key === 'ArrowDown' && query.trim().length >= 2) {
        fetchSuggestions(query);
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightedIndex(prev => (prev < suggestions.length - 1 ? prev + 1 : 0));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightedIndex(prev => (prev > 0 ? prev - 1 : suggestions.length - 1));
        break;
      case 'Enter':
        if (highlightedIndex >= 0 && highlightedIndex < suggestions.length) {
          e.preventDefault();
          handleSelectSuggestion(suggestions[highlightedIndex]);
        }
        break;
      case 'Escape':
        e.preventDefault();
        setIsOpen(false);
        setHighlightedIndex(-1);
        break;
      default:
        break;
    }
  };

  // Reverse geocode user coordinates via Nominatim
  const handleDetectLocation = async () => {
    if (disabled || isDetecting) return;
    setDetectError(null);

    if (!('geolocation' in navigator)) {
      setDetectError('Location services are not supported by your browser.');
      return;
    }

    setIsDetecting(true);

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const lat = position.coords.latitude;
          const lon = position.coords.longitude;
          const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10`;

          const res = await fetch(url, {
            headers: {
              'Accept-Language': 'en'
            }
          });

          if (!res.ok) {
            throw new Error('Reverse geocoding failed');
          }

          const data = await res.json();
          const addr = data.address || {};
          const city = addr.city || addr.town || addr.village || addr.county || addr.state_district;
          const state = addr.state;
          const country = addr.country;

          const parts = [city, state, country].filter(Boolean);
          const resolved = parts.join(', ') || data.display_name || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;

          setQuery(resolved);
          onChange(resolved);
          setIsOpen(false);
        } catch {
          setDetectError('Unable to resolve city name. You can enter your location manually.');
        } finally {
          setIsDetecting(false);
        }
      },
      (err) => {
        setIsDetecting(false);
        if (err.code === 1) { // PERMISSION_DENIED
          setDetectError('Location access was denied. Please enter your location manually.');
        } else if (err.code === 2) { // POSITION_UNAVAILABLE
          setDetectError('Location unavailable. Please enter your location manually.');
        } else if (err.code === 3) { // TIMEOUT
          setDetectError('Location request timed out. Please enter your location manually.');
        } else {
          setDetectError('Unable to detect location. Please enter manually.');
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 60000
      }
    );
  };

  return (
    <div className={`location-input-container ${className}`} ref={containerRef}>
      <div className="location-input-wrapper">
        <MapPin size={18} className="location-input-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          className={`location-input-field ${inputClassName}`}
          placeholder={placeholder}
          value={query}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (suggestions.length > 0) setIsOpen(true);
          }}
          disabled={disabled}
          required={required}
          autoComplete={autoComplete}
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-haspopup="listbox"
        />
        <button
          type="button"
          className="location-detect-btn"
          onClick={handleDetectLocation}
          disabled={disabled || isDetecting}
          title="Detect Current Location"
          aria-label="Detect current location"
        >
          {isDetecting ? (
            <Loader2 size={16} className="spinning" />
          ) : (
            <Crosshair size={16} />
          )}
        </button>
      </div>

      {detectError && (
        <div className="location-error-msg" role="alert">
          <AlertCircle size={12} style={{ display: 'inline', marginRight: '4px', verticalAlign: '-1px' }} />
          <span>{detectError}</span>
        </div>
      )}

      {isOpen && (
        <ul className="location-dropdown" role="listbox">
          {isLoading && suggestions.length === 0 && (
            <li className="location-status-row">
              <Loader2 size={14} className="spinning" />
              <span>Finding locations...</span>
            </li>
          )}

          {suggestions.map((item, index) => (
            <li
              key={`${item.displayName}-${index}`}
              role="option"
              aria-selected={highlightedIndex === index}
              className={`location-suggestion-item ${highlightedIndex === index ? 'active' : ''}`}
              onClick={() => handleSelectSuggestion(item)}
              onMouseEnter={() => setHighlightedIndex(index)}
            >
              <MapPin size={15} className="location-suggestion-icon" />
              <div className="location-suggestion-content">
                <span className="location-suggestion-main">
                  {item.city || item.displayName.split(',')[0]}
                </span>
                <span className="location-suggestion-sub">
                  {[item.state, item.country].filter(Boolean).join(', ') || item.displayName}
                </span>
              </div>
            </li>
          ))}

          {suggestions.length > 0 && (
            <li className="location-attribution">
              <span>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors</span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
};
