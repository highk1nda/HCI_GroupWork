
/**
 * Stores object groups separately from the 3D models.
 * Selecting one group member selects all members.
 * Group membership can be saved, undone, and restored.
 */

/** @type {Map<string, string[]>} */
const groupMap = new Map();

/** @type {Map<string, string>} */
const memberToGroup = new Map();

let nextNumber = 1;

// Generate a unique group ID
export function newId() {
  return `group-${nextNumber++}`;
}

// Get the group ID of an object
export function idFor(objectId) {
  return memberToGroup.get(objectId) ?? null;
}

// Get all objects belonging to the same group
export function membersFor(objectId) {
  const id = idFor(objectId);
  return id ? [...groupMap.get(id)] : [objectId];
}

// Include all members when selecting a grouped object
export function expand(objectIds) {
  const result = new Set();

  for (const id of objectIds) {
    for (const member of membersFor(id)) {
      result.add(member);
    }
  }

  return [...result];
}

// Find groups containing selected objects
export function containing(objectIds) {
  return [...new Set(objectIds.map(idFor).filter(Boolean))]
    .map((id) => ({
      id,
      members: [...groupMap.get(id)]
    }));
}

// Check if selected objects can be grouped
export function canGroup(objectIds) {
  return new Set(objectIds).size >= 2 &&
    objectIds.every((id) => !idFor(id));
}

// Create or restore a group
export function set(id, members) {
  const unique = [...new Set(members)];

  if (unique.length < 2) {
    throw new Error('A group requires at least two objects');
  }

  for (const member of unique) {
    const existing = idFor(member);

    if (existing && existing !== id) {
      throw new Error(`Object ${member} is already grouped`);
    }
  }

  remove(id);
  groupMap.set(id, unique);

  for (const member of unique) {
    memberToGroup.set(member, id);
  }

  const num = /^group-(\d+)$/.exec(id);

  if (num) {
    nextNumber = Math.max(nextNumber, Number(num[1]) + 1);
  }
}

// Ungroup objects without deleting them
export function remove(id) {
  const members = groupMap.get(id);

  if (!members) return;

  for (const member of members) {
    memberToGroup.delete(member);
  }

  groupMap.delete(id);
}

// Convert existing groups to saveable data
export function serialize(validIds) {
  return [...groupMap.entries()]
    .map(([id, members]) => ({
      id,
      members: members.filter((m) => validIds.has(m))
    }))
    .filter((g) => g.members.length >= 2);
}

// Remove all groups
export function clear() {
  groupMap.clear();
  memberToGroup.clear();
  nextNumber = 1;
}

// Restore groups from saved data
export function restore(savedGroups) {
  clear();

  for (const group of savedGroups) {
    set(group.id, group.members);
  }
}
