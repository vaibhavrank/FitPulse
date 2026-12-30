import { HeightSensor } from '../../modules/height-sensor';
import { workouts } from '../db';
import { WorkoutSensor } from './workoutSensor';

/** The only listener to the sensors. */
export const sensing = new WorkoutSensor(workouts, HeightSensor);
