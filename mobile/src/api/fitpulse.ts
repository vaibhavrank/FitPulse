import type { PartKind } from '../detect/parts';
import type { Climb } from '../height/climbs';
import type { ActivityType, RoutePoint, Squad, User } from '../types';
import { ApiClient, ApiError, type Tokens } from './client';

/** One activity within a workout, in seconds since its start. */
export interface SentPart {
  kind: PartKind;
  start: number;
  end: number;
  climbed_meters: number;
  descended_meters: number;
}

export interface ServerPart extends SentPart {
  distance_meters: number;
}

export interface SyncItem {
  event_id: string;
  squad_id: string;
  /** Left out for a workout with parts. */
  activity_type?: ActivityType;
  duration_seconds: number;
  occurred_at: string;
  route?: RoutePoint[];
  /** When the user paused, in the seconds of the route. */
  pauses?: number[];
  distance_meters?: number;
  floors_climbed?: number;
  parts?: SentPart[];
  climbs?: Climb[];
}

export interface SyncResult {
  event_id: string | null;
  status: 'accepted' | 'rejected';
  distance_meters: number | null;
  xp_earned: number | null;
  detail: string | null;
}

/** Activity stored on the server. */
export interface ActivityRecord {
  event_id: string;
  squad_id: string;
  activity_type: ActivityType;
  distance_meters: number;
  duration_seconds: number;
  xp_earned: number;
  occurred_at: string;
  floors_climbed: number | null;
  /** Null for a workout of one type. */
  parts?: ServerPart[] | null;
}

export interface Leaderboard {
  total_xp: number;
  total_activities: number;
  territories_controlled: number;
  current_streak_days: number;
  members: { rank: number; user_id: string; total_xp: number; activities_count: number }[];
}

export type GoalType = 'DISTANCE' | 'XP' | 'ACTIVITIES';

/** Squad goal; distances are in metres. */
export interface Challenge {
  challenge_id: string;
  title: string;
  goal_type: GoalType;
  target: number;
  progress: number;
  starts_at: string;
  ends_at: string;
  completed_at: string | null;
}

/** Part of the map, in degrees. */
export interface MapBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface Territory {
  territory_id: string;
  squad_id: string;
  /** Closed ring of longitude and latitude. */
  boundary: [longitude: number, latitude: number][];
}

export interface BuildingFloors {
  longitude: number;
  latitude: number;
  floors: number;
}

/** Every FitPulse endpoint that the app uses. */
export class FitPulseApi {
  constructor(
    readonly client: ApiClient,
    private readonly apiUrl: string,
    private readonly scoringUrl: string,
  ) {}

  register(email: string, password: string, displayName: string): Promise<User> {
    return this.startSession('register', { email, password, display_name: displayName });
  }

  login(email: string, password: string): Promise<User> {
    return this.startSession('login', { email, password });
  }

  private async startSession(path: 'login' | 'register', body: object): Promise<User> {
    const tokens = await this.post<Tokens>(`/auth/${path}`, body);
    await this.client.setTokens(tokens);
    try {
      return await this.get<User>('/auth/me');
    } catch (error) {
      await this.client.setTokens(null);
      throw error;
    }
  }

  async logout(): Promise<void> {
    const token = this.client.refreshToken;
    await this.client.setTokens(null);
    // Signing out must work offline too; the server session then expires by itself.
    if (token) await this.post('/auth/logout', { refresh_token: token }).catch(() => {});
  }

  registerPhone = (token: string) => this.post<void>('/devices/register', { token });
  unregisterPhone = (token: string) => this.post<void>('/devices/unregister', { token });

  squads = () => this.get<Squad[]>('/squads');
  createSquad = (name: string) => this.post<Squad>('/squads', { name });
  joinSquad = (code: string) => this.post<Squad>('/squads/join', { invite_code: code });

  async memberNames(squadId: string): Promise<Map<string, string>> {
    const members = await this.get<{ user_id: string; display_name: string }[]>(
      `/squads/${squadId}/members`,
    );
    return new Map(members.map((member) => [member.user_id, member.display_name]));
  }

  /** Returns null until the squad has its first scored activity. */
  async leaderboard(squadId: string): Promise<Leaderboard | null> {
    try {
      return await this.client.request<Leaderboard>(
        `${this.scoringUrl}/api/v1/leaderboards/${squadId}`,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  }

  challenges(squadId: string): Promise<Challenge[]> {
    return this.client.request<Challenge[]>(`${this.scoringUrl}/api/v1/challenges/${squadId}`);
  }

  async createChallenge(
    squadId: string,
    challenge: Omit<Challenge, 'progress' | 'completed_at'>,
  ): Promise<void> {
    await this.post(`/squads/${squadId}/challenges`, challenge);
  }

  territories({ west, south, east, north }: MapBox): Promise<Territory[]> {
    return this.client.request<Territory[]>(
      `${this.scoringUrl}/api/v1/territories?west=${west}&south=${south}&east=${east}&north=${north}`,
    );
  }

  /** Numbers of floors that other users gave for buildings. */
  buildingFloors({ west, south, east, north }: MapBox): Promise<BuildingFloors[]> {
    return this.get(`/buildings/floors?west=${west}&south=${south}&east=${east}&north=${north}`);
  }

  shareBuildingFloors = (building: BuildingFloors) =>
    this.post<void>('/buildings/floors', building);

  /** The user's latest activities, from any phone and any earlier install. */
  activities = () => this.get<ActivityRecord[]>('/activities');

  /** The GPS route, stairs and lifts of one of the user's own finished workouts. */
  route = (eventId: string) =>
    this.get<{ points: RoutePoint[]; pauses: number[]; climbs?: Climb[] }>(`/activities/${eventId}/route`);

  async sync(activities: SyncItem[]): Promise<SyncResult[]> {
    const response = await this.client.request<{ results: SyncResult[] }>(
      `${this.apiUrl}/api/v1/activities/sync`,
      { method: 'POST', body: { activities } },
    );
    return response.results;
  }

  private get<T>(path: string): Promise<T> {
    return this.client.request<T>(`${this.apiUrl}/api/v1${path}`);
  }

  private post<T>(path: string, body: object): Promise<T> {
    return this.client.request<T>(`${this.apiUrl}/api/v1${path}`, { method: 'POST', body });
  }
}
