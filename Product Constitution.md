

# 📜 StudyFlow Product Constitution

### Version 1.0 • Product Contract • Source of Truth

---

## 1. Product Identity

**StudyFlow is a minimalist digital timetable for Windows.**

Its job is not to manage the user's entire life.

Its job is to answer one question:

> **"What am I supposed to do right now?"**

Everything in the product must support this goal.

StudyFlow should feel:

- calm
    
- predictable
    
- fast
    
- minimal
    
- trustworthy
    
- offline
    
- user-controlled
    

---

# 2. Core Promise 🔒

> ## **StudyFlow never changes your timetable unless you explicitly ask it to.**

This is the most important product rule.

By default, StudyFlow must **not**:

- reorder sessions
    
- optimize the timetable
    
- apply priority automatically
    
- apply energy automatically
    
- apply fatigue calculations
    
- compress sessions
    
- move sessions
    
- run recovery automatically
    
- filter the timetable
    
- replace the user's original schedule
    

The timetable created by the user is the source of truth.

---

# 3. Default Experience

When the user opens StudyFlow:

```text
Open StudyFlow
      ↓
See today's timetable
      ↓
See current session
      ↓
Study
      ↓
Mark Complete
      ↓
See next session
```

That's the primary daily loop.

No dashboard.

No analytics wall.

No "AI recommendations".

No automatic schedule optimization.

No unnecessary decisions.

---

# 4. Timetable Creation

The simplest creation flow should be:

```text
Create / Edit Timetable
        ↓
Choose empty time slot
        ↓
Enter subject / activity
        ↓
Set duration
        ↓
Save
        ↓
Timetable appears exactly as created
```

The user should not be required to understand:

- fatigue
    
- cognitive load
    
- scheduling algorithms
    
- optimization
    
- quality scores
    
- recovery policies
    

to create a normal timetable.

---

# 5. User-Facing Block Types

StudyFlow should expose only **three primary concepts** to normal users:

### 📚 Study

A session the user intends to study.

Examples:

- Mathematics
    
- Physics
    
- Reasoning
    
- Revision
    
- Mock Test
    

### 🔒 Fixed

Something that happens at a specific time and should not be moved during adjustment.

Examples:

- Lunch
    
- Dinner
    
- College
    
- Gym
    
- Travel
    
- Custom commitment
    

### ☕ Break

A deliberate rest period.

---

### Internal architecture

The existing `TimelineBlock` discriminated-union architecture may remain internally.

The internal model can support additional block variants where technically useful.

**Internal extensibility must not become user-facing complexity.**

This distinction is important.

---

# 6. Original Timetable = Default Truth

There are two conceptual states:

```text
ORIGINAL TIMETABLE
        +
TEMPORARY ADJUSTMENT
```

The original timetable must remain unchanged unless the user explicitly chooses to save a modification.

Default:

```text
Original timetable
        ↓
Displayed exactly
```

Not:

```text
Original
 ↓
Optimizer
 ↓
Fatigue
 ↓
Priority
 ↓
Filtered
 ↓
Displayed
```

The latter violates the product contract.

---

# 7. Schedule Adjustment

Adjustment is an **explicit action**.

The user must deliberately choose:

> **Adjust Schedule**

Only then may StudyFlow modify the day's timeline.

The adjustment system should be:

- deterministic
    
- understandable
    
- reversible
    
- user-controlled
    

The user should be able to see what changed.

---

# 8. Fixed Blocks Are Anchors

When adjusting a schedule:

```text
Fixed Block
     ↓
IMMOVABLE
```

Example:

```text
09:00 Maths
10:00 Physics
11:00 Lunch 🔒
12:00 Chemistry
```

If the user is late, Lunch remains at its defined time unless the **user explicitly edits Lunch itself**.

Flexible study sessions may be adjusted around fixed blocks.

---

# 9. Sleep Boundary Is Absolute 🌙

The timetable must never extend beyond the configured sleep boundary because of automatic adjustment.

Rule:

> **Sleep time is a hard boundary, not a preference.**

If everything cannot fit before sleep:

- do not violate sleep time
    
- do not silently extend the day
    
- preserve fixed blocks
    
- handle remaining sessions using the defined adjustment behavior
    

No:

```text
Sleep: 02:00

02:00 → 02:45 Study
```

Never.

---

# 10. Multiple Timetables

Users may create multiple timetables.

Examples:

```text
College
Home Study
Exam Mode
```

But:

> **Only one timetable can be active at a time.**

Inactive timetables remain available but do not participate in the current schedule.

This keeps multiple use cases possible without making the daily experience confusing.

---

# 11. Smart Features Are Secondary

Features such as:

- recurrence
    
- advanced adjustment rules
    
- import/export
    
- additional block types
    
- advanced scheduling options
    

may exist when genuinely useful.

But they must never dominate the primary workflow.

### Rule:

> **Advanced capability should not become mandatory complexity.**

---

# 12. What StudyFlow Is NOT

StudyFlow is not intended to become:

❌ Google Calendar replacement  
❌ Project management tool  
❌ Habit tracker  
❌ Analytics dashboard  
❌ AI life coach  
❌ Team planner  
❌ Enterprise scheduler  
❌ Complex productivity suite

The product should resist feature accumulation that does not directly improve the timetable experience.

---

# 13. Engineering Principle

The product should prefer:

> **Simple + deterministic + understandable**

over:

> **Complex + intelligent + impressive**

A technically sophisticated feature should only survive if it provides meaningful user value.

This directly follows the audit conclusion that technical sophistication should not be confused with product value.

---

# 14. The Product Decision Test

Before adding **any** feature, ask:

### Question 1

Does this make creating or following a timetable meaningfully better?

### Question 2

Does the user understand why they need it?

### Question 3

Can the feature remain invisible until needed?

### Question 4

Does it preserve user control?

### Question 5

Does its value justify the complexity it adds?

If the answer is mostly **no**:

> **Don't add it.**

---

# 15. The North Star

Everything ultimately comes back to this:

```text
             STUDYFLOW
                 │
                 ▼
        "What do I do now?"
                 │
                 ▼
          Today's Timeline
                 │
                 ▼
           Current Session
                 │
                 ▼
              Study
                 │
                 ▼
             Complete
                 │
                 ▼
           Next Session
```

And when life disrupts the plan:

```text
Original Timetable
        │
        ▼
"Adjust Schedule"
        │
        ▼
Deterministic Adjustment
        │
        ├── Fixed blocks protected
        ├── Sleep protected
        └── Original preserved
```

---

# 🏁 The One-Sentence Constitution

If we ever disagree about a feature, architecture, UI, or scheduling behavior, this sentence wins:

> ## **StudyFlow is a minimalist, offline-first digital timetable that preserves the user's plan exactly and only changes it when the user explicitly asks it to.**

**This is now the product north star.**

And importantly, **we don't need another broad Deep Research round before acting on this**. The reports have already given us enough evidence for the product direction. The next phase should be turning this constitution into a **Keep / Simplify / Remove / Advanced matrix against the actual codebase**, and then a surgical implementation plan.