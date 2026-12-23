import "./rooms-dropdown.scss"
import Checkbox from '@mui/material/Checkbox';
import MenuItem from '@mui/material/MenuItem';
import FormControl from '@mui/material/FormControl';
import InputBase from '@mui/material/InputBase';
import ListItemText from '@mui/material/ListItemText';
import Select from '@mui/material/Select';

import {useState} from '@wordpress/element';
import { __ } from '@wordpress/i18n';
import {ROOM_NAMES, ROOM_SLUGS} from "../../../../../inc/values";

const ITEM_HEIGHT = 44;
const ITEM_PADDING_TOP = 8;
const MenuProps = {
    anchorOrigin: {vertical: 'bottom', horizontal: 'right'},
    transformOrigin: {vertical: 'top', horizontal: 'right'},
    slotProps: {
        paper: {
            className: 'soli-cal-category-menu',
            style: {
                maxHeight: ITEM_HEIGHT * 5.5 + ITEM_PADDING_TOP,
            },
        },
    },
};

export default function RoomsDropdown({rooms, onChange, disabled}) {
    const [_rooms, setRooms] = useState([...rooms]);

    const saveAllRooms = (rooms) => {
        setRooms([...rooms]);
        onChange(rooms);
    }

    const renderRooms = () => {
        if (_rooms.length === ROOM_SLUGS.length) {
            return __("Whole building", "soli-event");
        }
        return ROOM_NAMES.filter((_, index) => _rooms.includes(ROOM_SLUGS[index])).join(', ');
    }

    return (
        <FormControl className={"category-filter room-filter" + (_rooms.length !== ROOM_SLUGS.length ? " is-active" : "")}
                     disabled={disabled}>
            <Select
                multiple
                value={_rooms}
                onChange={(e) => saveAllRooms(e.target.value)}
                renderValue={renderRooms}
                input={<InputBase/>}
                inputProps={{'aria-label': __("Filter by room", "soli-event")}}
                MenuProps={MenuProps}>
                {
                    ROOM_SLUGS.map((name, index) => (
                        <MenuItem key={index} value={name} dense>
                            <Checkbox size="small" checked={_rooms.includes(name)}/>
                            <ListItemText primary={ROOM_NAMES[index]}/>
                        </MenuItem>)
                    )
                }
            </Select>
        </FormControl>
    );
}
