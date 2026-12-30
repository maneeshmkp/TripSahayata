import { useState } from "react"
import { Plus, Minus, Loader2 } from "lucide-react"
import { itineraryAPI } from "../../../services/api"
import { itineraryRequestErrorMessage } from "../../../utils/itineraryRequestError"
import {
  SCHEDULE_ACTIVITY_CATEGORIES,
  addScheduleActivity,
  addScheduleDay,
  buildScheduleUpdatePayload,
  editScheduleActivity,
  editScheduleDay,
  removeScheduleActivity,
  removeScheduleDay,
  scheduleClientError,
  scheduleDraftFromItinerary,
} from "../../../utils/scheduleDraft"

export default function ScheduleEditor({ itinerary, onCancel, onSaved }) {
  const [draft, setDraft] = useState(() => scheduleDraftFromItinerary(itinerary))
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState("")
  const issue = notice || scheduleClientError(draft)

  const save = async () => {
    const blocked = scheduleClientError(draft)
    if (blocked) {
      setNotice(blocked)
      return
    }
    setSaving(true)
    setNotice("")
    try {
      const response = await itineraryAPI.updateSchedule(itinerary._id, buildScheduleUpdatePayload(draft))
      onSaved?.(response.data?.data)
    } catch (error) {
      setNotice(itineraryRequestErrorMessage(error, "Could not save the schedule."))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {draft.numberOfNights} nights, {draft.days.length} days. The schedule must be nights plus one day.
        </p>
        <button
          type="button"
          onClick={() => setDraft((current) => addScheduleDay(current))}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium"
        >
          <Plus className="h-4 w-4" />
          Add Day
        </button>
      </div>
      {issue ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {issue}
        </p>
      ) : null}
      {draft.days.map((day, dayIndex) => (
        <section key={day._id || `day-${day.dayNumber}`} className="tp-card space-y-4 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-heading text-lg font-semibold">Day {day.dayNumber}</h3>
            <button
              type="button"
              aria-label={`Remove day ${day.dayNumber}`}
              onClick={() => setDraft((current) => removeScheduleDay(current, dayIndex))}
              className="rounded-lg border border-border p-2"
            >
              <Minus className="h-4 w-4" />
            </button>
          </div>
          <label className="block text-sm">
            Day route / theme (optional)
            <input
              value={day.dayLabel}
              onChange={(event) => setDraft((current) => editScheduleDay(current, dayIndex, "dayLabel", event.target.value))}
              className="form-input mt-1"
            />
          </label>
          <div className="grid gap-3 md:grid-cols-2">
            <input
              aria-label={`Day ${day.dayNumber} lodging name`}
              value={day.hotel.name}
              placeholder="Lodging name"
              onChange={(event) => setDraft((current) => editScheduleDay(current, dayIndex, "hotel.name", event.target.value))}
              className="form-input"
            />
            <input
              aria-label={`Day ${day.dayNumber} lodging location`}
              value={day.hotel.location}
              placeholder="Lodging area or address"
              onChange={(event) => setDraft((current) => editScheduleDay(current, dayIndex, "hotel.location", event.target.value))}
              className="form-input"
            />
          </div>
          <div className="space-y-3">
            {day.activities.map((activity, activityIndex) => (
              <div key={activity._id || activity.clientKey} className="space-y-2 rounded-lg border border-border p-3">
                <div className="flex justify-end">
                  <button
                    type="button"
                    aria-label={`Remove activity ${activityIndex + 1} on day ${day.dayNumber}`}
                    onClick={() => setDraft((current) => removeScheduleActivity(current, dayIndex, activityIndex))}
                    className="rounded-lg border border-border p-2"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                </div>
                <input
                  aria-label={`Day ${day.dayNumber} activity ${activityIndex + 1} name`}
                  value={activity.name}
                  placeholder="Activity name"
                  onChange={(event) =>
                    setDraft((current) => editScheduleActivity(current, dayIndex, activityIndex, "name", event.target.value))
                  }
                  className="form-input"
                />
                <div className="grid gap-2 md:grid-cols-2">
                  <input
                    aria-label={`Day ${day.dayNumber} activity ${activityIndex + 1} location`}
                    value={activity.location}
                    placeholder="Location"
                    onChange={(event) =>
                      setDraft((current) => editScheduleActivity(current, dayIndex, activityIndex, "location", event.target.value))
                    }
                    className="form-input"
                  />
                  <input
                    aria-label={`Day ${day.dayNumber} activity ${activityIndex + 1} time`}
                    value={activity.time}
                    placeholder="Time"
                    onChange={(event) =>
                      setDraft((current) => editScheduleActivity(current, dayIndex, activityIndex, "time", event.target.value))
                    }
                    className="form-input"
                  />
                </div>
                <div className="grid gap-2 md:grid-cols-3">
                  <select
                    aria-label={`Day ${day.dayNumber} activity ${activityIndex + 1} category`}
                    value={activity.category}
                    onChange={(event) =>
                      setDraft((current) => editScheduleActivity(current, dayIndex, activityIndex, "category", event.target.value))
                    }
                    className="form-input"
                  >
                    {SCHEDULE_ACTIVITY_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={`Day ${day.dayNumber} activity ${activityIndex + 1} duration`}
                    value={activity.duration}
                    placeholder="Duration"
                    onChange={(event) =>
                      setDraft((current) => editScheduleActivity(current, dayIndex, activityIndex, "duration", event.target.value))
                    }
                    className="form-input"
                  />
                  <input
                    aria-label={`Day ${day.dayNumber} activity ${activityIndex + 1} cost`}
                    value={activity.cost}
                    inputMode="decimal"
                    placeholder="Cost estimate"
                    onChange={(event) =>
                      setDraft((current) => editScheduleActivity(current, dayIndex, activityIndex, "cost", event.target.value))
                    }
                    className="form-input"
                  />
                </div>
                <textarea
                  aria-label={`Day ${day.dayNumber} activity ${activityIndex + 1} description`}
                  value={activity.description}
                  placeholder="Activity description"
                  rows={2}
                  onChange={(event) =>
                    setDraft((current) => editScheduleActivity(current, dayIndex, activityIndex, "description", event.target.value))
                  }
                  className="form-input"
                />
              </div>
            ))}
            <button
              type="button"
              onClick={() => setDraft((current) => addScheduleActivity(current, dayIndex))}
              className="inline-flex items-center gap-2 text-sm font-medium"
            >
              <Plus className="h-4 w-4" />
              Add activity
            </button>
          </div>
        </section>
      ))}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Save schedule
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-lg border border-border px-4 py-2 text-sm font-medium">
          Cancel
        </button>
      </div>
    </div>
  )
}
