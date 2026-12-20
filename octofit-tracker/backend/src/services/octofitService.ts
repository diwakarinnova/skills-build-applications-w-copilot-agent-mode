import mongoose from 'mongoose';
import { Activity, Team, User, Workout } from '../models/index.js';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function isObjectId(value: unknown): value is string {
  return typeof value === 'string' && mongoose.Types.ObjectId.isValid(value);
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Activity data is required');
  const body = input as Record<string, unknown>;
  const { userId, teamId, type, minutes } = body;
  if (!isObjectId(userId) || !isObjectId(teamId)) throw httpError(400, 'Valid userId and teamId are required');
  if (typeof type !== 'string' || !type.trim()) throw httpError(400, 'Activity type is required');
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 1) throw httpError(400, 'Minutes must be a positive number');

  const [user, team] = await Promise.all([
    User.findById(userId).lean(),
    Team.findById(teamId).lean(),
  ]);
  if (!user || !team) throw httpError(404, 'User or team not found');

  const activity = await Activity.create({
    user: userId,
    team: teamId,
    type: type.trim(),
    minutes,
    points: minutes,
    occurredAt: new Date(),
  });
  return activity.toObject();
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Team data is required');
  const body = input as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const mascot = typeof body.mascot === 'string' ? body.mascot.trim() : '';
  if (!name) throw httpError(400, 'Team name is required');
  if (!mascot) throw httpError(400, 'Team mascot is required');

  const memberIds: mongoose.Types.ObjectId[] = [];
  if (Array.isArray(body.members)) {
    for (const member of body.members) {
      if (typeof member !== 'string' || !mongoose.Types.ObjectId.isValid(member)) {
        throw httpError(400, 'Team members must be valid user IDs');
      }
      memberIds.push(new mongoose.Types.ObjectId(member));
    }
  }

  const team = await Team.create({ name, mascot, members: memberIds });
  return team.toObject();
}

export async function getLeaderboard() {
  const totals = new Map<string, number>();
  const activities = await Activity.find().lean();
  for (const activity of activities) {
    const teamId = activity.team.toString();
    totals.set(teamId, (totals.get(teamId) ?? 0) + activity.points);
  }

  const teams = await Team.find({ _id: { $in: [...totals.keys()] } }).lean();
  return teams
    .map((team) => ({
      teamName: team.name,
      totalPoints: totals.get(team._id.toString()) ?? 0,
    }))
    .sort((a, b) => b.totalPoints - a.totalPoints || a.teamName.localeCompare(b.teamName))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(userEmail: string) {
  const user = await User.findOne({ email: userEmail.trim().toLowerCase() }).lean();
  if (!user) throw httpError(404, 'User not found');

  const recentActivities = await Activity.find({ user: user._id }).sort({ occurredAt: -1 }).limit(5).lean();
  const recentTypes = recentActivities.map((activity) => activity.type.toLowerCase());
  const goal = user.fitnessGoal?.trim().toLowerCase();
  const focus = goal || recentTypes[0] || '';

  const matching = await Workout.find({
    $or: [
      ...(focus ? [{ focus: new RegExp(`^${focus}$`, 'i') }] : []),
      ...recentTypes.map((type) => ({ focus: new RegExp(type, 'i') })),
    ],
  }).lean();

  const suggestions = matching.length
    ? matching
    : await Workout.find().lean();

  return suggestions.map((workout) => {
    const reasonSource = recentTypes.includes(workout.focus.toLowerCase())
      ? `Based on your recent ${recentTypes[0]} activity`
      : `Matches your ${goal || 'fitness'} goal`;
    return { ...workout, reason: `${reasonSource}; this workout supports ${workout.focus}.` };
  }).sort((a, b) => {
    const aMatch = a.focus.toLowerCase() === focus ? 0 : 1;
    const bMatch = b.focus.toLowerCase() === focus ? 0 : 1;
    return aMatch - bMatch;
  });
}

export { User };
